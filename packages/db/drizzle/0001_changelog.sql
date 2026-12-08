-- Grant membership to a dedicated runtime login separately from this migration.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'specai_core_writer') THEN
    CREATE ROLE specai_core_writer NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "changelog_entries" (
	"namespace" text NOT NULL,
	"sha" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"type" text NOT NULL,
	"scope" text,
	"is_breaking" boolean DEFAULT false NOT NULL,
	"author_name" text NOT NULL,
	"author_login" text,
	"author_avatar_url" text,
	"co_authors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"committed_at" timestamp with time zone NOT NULL,
	"html_url" text,
	"is_visible" boolean DEFAULT false NOT NULL,
	"hidden_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search_doc" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || body || ' ' || coalesce(scope, ''))) STORED,
	CONSTRAINT "changelog_entries_namespace_sha_pk" PRIMARY KEY("namespace","sha"),
	CONSTRAINT "changelog_entry_namespace" CHECK ("changelog_entries"."namespace" in ('dev', 'prod')),
	CONSTRAINT "changelog_entry_sha" CHECK ("changelog_entries"."sha" ~ '^[0-9a-f]{40}$'),
	CONSTRAINT "changelog_entry_lengths" CHECK (char_length("changelog_entries"."title") between 1 and 160 and char_length("changelog_entries"."body") <= 1200),
	CONSTRAINT "changelog_entry_type" CHECK ("changelog_entries"."type" in ('feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert', 'other')),
	CONSTRAINT "changelog_co_authors_array" CHECK (jsonb_typeof("changelog_entries"."co_authors") = 'array'),
	CONSTRAINT "changelog_entry_visibility" CHECK ("changelog_entries"."is_visible" or "changelog_entries"."hidden_reason" is not null),
	CONSTRAINT "changelog_entry_html_https" CHECK ("changelog_entries"."html_url" like 'https://%'),
	CONSTRAINT "changelog_entry_avatar_https" CHECK ("changelog_entries"."author_avatar_url" like 'https://%')
);
--> statement-breakpoint
ALTER TABLE "changelog_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "changelog_sync_state" (
	"namespace" text NOT NULL,
	"source" text NOT NULL,
	"last_synced_sha" text,
	"etag" text,
	"revision" bigint DEFAULT 0 NOT NULL,
	"cache_revision" bigint DEFAULT 0 NOT NULL,
	"last_success" timestamp with time zone,
	"last_failure" timestamp with time zone,
	"error_code" text,
	CONSTRAINT "changelog_sync_state_namespace_source_pk" PRIMARY KEY("namespace","source"),
	CONSTRAINT "changelog_sync_namespace" CHECK ("changelog_sync_state"."namespace" in ('dev', 'prod')),
	CONSTRAINT "changelog_sync_sha" CHECK ("changelog_sync_state"."last_synced_sha" ~ '^[0-9a-f]{40}$'),
	CONSTRAINT "changelog_sync_revision" CHECK ("changelog_sync_state"."cache_revision" between 0 and "changelog_sync_state"."revision")
);
--> statement-breakpoint
ALTER TABLE "changelog_sync_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"namespace" text NOT NULL,
	"delivery_id" text NOT NULL,
	"event" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"processed_at" timestamp with time zone,
	"error_code" text,
	CONSTRAINT "webhook_deliveries_namespace_delivery_id_pk" PRIMARY KEY("namespace","delivery_id"),
	CONSTRAINT "changelog_delivery_namespace" CHECK ("webhook_deliveries"."namespace" in ('dev', 'prod')),
	CONSTRAINT "changelog_delivery_status" CHECK ("webhook_deliveries"."status" in ('pending', 'processed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "changes_date" ON "changelog_entries" USING btree ("namespace","committed_at" DESC NULLS LAST,"sha" DESC NULLS LAST) WHERE "changelog_entries"."is_visible";--> statement-breakpoint
CREATE INDEX "changes_type" ON "changelog_entries" USING btree ("namespace","type","committed_at" DESC NULLS LAST,"sha" DESC NULLS LAST) WHERE "changelog_entries"."is_visible";--> statement-breakpoint
CREATE INDEX "changes_scope" ON "changelog_entries" USING btree ("namespace","scope","committed_at" DESC NULLS LAST,"sha" DESC NULLS LAST) WHERE "changelog_entries"."is_visible";--> statement-breakpoint
CREATE INDEX "changes_author" ON "changelog_entries" USING btree ("namespace","author_login","committed_at" DESC NULLS LAST,"sha" DESC NULLS LAST) WHERE "changelog_entries"."is_visible";--> statement-breakpoint
CREATE INDEX "changes_search" ON "changelog_entries" USING gin ("search_doc") WHERE "changelog_entries"."is_visible";--> statement-breakpoint
CREATE INDEX "changelog_delivery_status_date" ON "webhook_deliveries" USING btree ("namespace","status","received_at");--> statement-breakpoint
CREATE POLICY "core_entries_access" ON "changelog_entries" AS PERMISSIVE FOR ALL TO "specai_core_writer" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "core_sync_access" ON "changelog_sync_state" AS PERMISSIVE FOR ALL TO "specai_core_writer" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "core_delivery_access" ON "webhook_deliveries" AS PERMISSIVE FOR ALL TO "specai_core_writer" USING (true) WITH CHECK (true);
--> statement-breakpoint
REVOKE ALL ON public.changelog_entries, public.changelog_sync_state, public.webhook_deliveries FROM PUBLIC;
--> statement-breakpoint
-- Supabase default privileges may grant access to its API roles on new tables.
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE ALL ON public.changelog_entries, public.changelog_sync_state, public.webhook_deliveries FROM %I',
        api_role
      );
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO specai_core_writer;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.changelog_entries, public.changelog_sync_state, public.webhook_deliveries TO specai_core_writer;
--> statement-breakpoint
GRANT DELETE ON public.webhook_deliveries TO specai_core_writer;
