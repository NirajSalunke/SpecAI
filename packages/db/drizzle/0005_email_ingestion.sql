DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'specai_ingestion_writer') THEN
    CREATE ROLE specai_ingestion_writer NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'specai_ingestion_db') THEN
    CREATE ROLE specai_ingestion_db NOLOGIN NOBYPASSRLS;
  END IF;
END;
$$;
--> statement-breakpoint
GRANT specai_ingestion_db TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA public TO specai_ingestion_db;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO specai_ingestion_writer;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_id_unique" UNIQUE("workspace_id","id");--> statement-breakpoint
CREATE TABLE "inbound_email_attachments" (
	"email_id" uuid NOT NULL,
	"part_index" integer NOT NULL,
	"object_path" text NOT NULL,
	"file_name" text,
	"content_type" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"content_id" text,
	"disposition" text,
	CONSTRAINT "inbound_email_attachment_part_pk" PRIMARY KEY("email_id","part_index"),
	CONSTRAINT "inbound_email_attachment_bounds" CHECK ("inbound_email_attachments"."part_index" >= 0 and "inbound_email_attachments"."byte_size" >= 0 and length(btrim("inbound_email_attachments"."content_type")) > 0)
);
--> statement-breakpoint
ALTER TABLE "inbound_email_attachments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inbound_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"alias_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"delivery_id" text NOT NULL,
	"status" text DEFAULT 'processing' NOT NULL,
	"metadata" jsonb,
	"raw_object_path" text,
	"received_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp (3) with time zone,
	CONSTRAINT "inbound_email_delivery_unique" UNIQUE("provider","delivery_id","alias_id"),
	CONSTRAINT "inbound_email_delivery_identity" CHECK (char_length(btrim("inbound_emails"."provider")) between 1 and 80 and char_length(btrim("inbound_emails"."delivery_id")) between 1 and 256),
	CONSTRAINT "inbound_email_capture_state" CHECK (
    ("inbound_emails"."status" = 'processing' and "inbound_emails"."completed_at" is null and "inbound_emails"."raw_object_path" is null and "inbound_emails"."metadata" is null)
    or
    ("inbound_emails"."status" = 'complete' and "inbound_emails"."completed_at" is not null and "inbound_emails"."raw_object_path" is not null and jsonb_typeof("inbound_emails"."metadata") = 'object' and "inbound_emails"."metadata" is not null)
  )
);
--> statement-breakpoint
ALTER TABLE "inbound_emails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_email_alias_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"previous_alias_id" uuid,
	"next_alias_id" uuid,
	"action" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text,
	"actor_id" text,
	"recorded_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_email_alias_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_email_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"address" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"disabled_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_email_alias_address_unique" UNIQUE("address"),
	CONSTRAINT "project_email_alias_tenant_id_unique" UNIQUE("workspace_id","project_id","id"),
	CONSTRAINT "project_email_alias_active_primary" CHECK (not "project_email_aliases"."is_primary" or "project_email_aliases"."disabled_at" is null),
	CONSTRAINT "project_email_alias_canonical_address" CHECK ("project_email_aliases"."address" = lower(btrim("project_email_aliases"."address")) and char_length("project_email_aliases"."address") between 3 and 254)
);
--> statement-breakpoint
ALTER TABLE "project_email_aliases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inbound_email_attachments" ADD CONSTRAINT "inbound_email_attachments_email_id_inbound_emails_id_fk" FOREIGN KEY ("email_id") REFERENCES "public"."inbound_emails"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_email_alias_tenant_fk" FOREIGN KEY ("workspace_id","project_id","alias_id") REFERENCES "public"."project_email_aliases"("workspace_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_email_alias_events" ADD CONSTRAINT "project_email_alias_event_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."projects"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_email_alias_events" ADD CONSTRAINT "project_email_alias_event_previous_fk" FOREIGN KEY ("workspace_id","project_id","previous_alias_id") REFERENCES "public"."project_email_aliases"("workspace_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_email_alias_events" ADD CONSTRAINT "project_email_alias_event_next_fk" FOREIGN KEY ("workspace_id","project_id","next_alias_id") REFERENCES "public"."project_email_aliases"("workspace_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_email_aliases" ADD CONSTRAINT "project_email_alias_project_fk" FOREIGN KEY ("workspace_id","project_id") REFERENCES "public"."projects"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inbound_email_project_received" ON "inbound_emails" USING btree ("workspace_id","project_id","received_at");--> statement-breakpoint
CREATE INDEX "project_email_alias_event_project_history" ON "project_email_alias_events" USING btree ("workspace_id","project_id","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_email_alias_one_primary" ON "project_email_aliases" USING btree ("workspace_id","project_id") WHERE "project_email_aliases"."is_primary";--> statement-breakpoint
CREATE POLICY "ingestion_attachment_workspace" ON "inbound_email_attachments" AS PERMISSIVE FOR ALL TO "specai_ingestion_db" USING (exists (select 1 from public.inbound_emails where id = inbound_email_attachments.email_id)) WITH CHECK (exists (select 1 from public.inbound_emails where id = inbound_email_attachments.email_id));--> statement-breakpoint
CREATE POLICY "ingestion_email_workspace" ON "inbound_emails" AS PERMISSIVE FOR ALL TO "specai_ingestion_db" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "ingestion_exact_alias_lookup" ON "project_email_aliases" AS PERMISSIVE FOR SELECT TO "specai_ingestion_db" USING (address = current_setting('app.ingest_recipient', true) and disabled_at is null);--> statement-breakpoint
CREATE POLICY "ingestion_project_read" ON "projects" AS PERMISSIVE FOR SELECT TO "specai_ingestion_db" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "ingestion_project_lock" ON "projects" AS PERMISSIVE FOR UPDATE TO "specai_ingestion_db" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "ingestion_workspace_read" ON "workspaces" AS PERMISSIVE FOR SELECT TO "specai_ingestion_db" USING (id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "ingestion_workspace_lock" ON "workspaces" AS PERMISSIVE FOR UPDATE TO "specai_ingestion_db" USING (id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (false);
--> statement-breakpoint
GRANT SELECT (id, deleted_at), UPDATE (id) ON public.workspaces TO specai_ingestion_db;
--> statement-breakpoint
GRANT SELECT (id, workspace_id, archived_at), UPDATE (id) ON public.projects TO specai_ingestion_db;
--> statement-breakpoint
GRANT SELECT (id, workspace_id, project_id, address, disabled_at) ON public.project_email_aliases TO specai_ingestion_db;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.inbound_emails TO specai_ingestion_db;
--> statement-breakpoint
GRANT UPDATE (status, metadata, raw_object_path, completed_at) ON public.inbound_emails TO specai_ingestion_db;
--> statement-breakpoint
GRANT INSERT ON public.inbound_email_attachments TO specai_ingestion_db;
--> statement-breakpoint
CREATE FUNCTION public.resolve_intake_alias(recipient text)
RETURNS TABLE (alias_id uuid, workspace_id uuid, project_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  destination record;
  previous_recipient text := coalesce(current_setting('app.ingest_recipient', true), '');
  previous_workspace text := coalesce(current_setting('app.workspace_id', true), '');
BEGIN
  -- Managed PostgreSQL roles can set custom parameters at runtime.
  -- Restore both settings before returning so repeated calls cannot share scope.
  PERFORM set_config('app.ingest_recipient', lower(btrim(recipient)), true);
  SELECT a.id, a.workspace_id, a.project_id INTO destination
  FROM public.project_email_aliases a
  WHERE a.address = lower(btrim(recipient));

  IF FOUND THEN
    PERFORM set_config('app.workspace_id', destination.workspace_id::text, true);
    RETURN QUERY
      SELECT destination.id, destination.workspace_id, destination.project_id
      FROM public.workspaces w
      JOIN public.projects p ON p.workspace_id = w.id
      WHERE w.id = destination.workspace_id AND w.deleted_at IS NULL
        AND p.id = destination.project_id AND p.archived_at IS NULL;
  END IF;
  PERFORM set_config('app.ingest_recipient', previous_recipient, true);
  PERFORM set_config('app.workspace_id', previous_workspace, true);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.claim_intake_email(recipient text, provider_name text, provider_delivery_id text)
RETURNS TABLE (email_id uuid, workspace_id uuid, project_id uuid, alias_id uuid, status text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  destination record;
  previous_workspace text := coalesce(current_setting('app.workspace_id', true), '');
BEGIN
  SELECT * INTO destination FROM public.resolve_intake_alias(recipient);
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM set_config('app.workspace_id', destination.workspace_id::text, true);

  INSERT INTO public.inbound_emails (workspace_id, project_id, alias_id, provider, delivery_id)
  VALUES (destination.workspace_id, destination.project_id, destination.alias_id, provider_name, provider_delivery_id)
  ON CONFLICT ON CONSTRAINT inbound_email_delivery_unique DO NOTHING;

  RETURN QUERY
    SELECT e.id, e.workspace_id, e.project_id, e.alias_id, e.status
    FROM public.inbound_emails e
    WHERE e.provider = provider_name AND e.delivery_id = provider_delivery_id
      AND e.alias_id = destination.alias_id;
  PERFORM set_config('app.workspace_id', previous_workspace, true);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.complete_intake_email(recipient text, claimed_id uuid, message jsonb, parts jsonb)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  destination record;
  prefix text;
  previous_workspace text := coalesce(current_setting('app.workspace_id', true), '');
  completed boolean := false;
BEGIN
  SELECT * INTO destination FROM public.resolve_intake_alias(recipient);
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM set_config('app.workspace_id', destination.workspace_id::text, true);

  <<capture>>
  BEGIN
    -- Lock in workspace, project, and email order.
    PERFORM 1 FROM public.workspaces w
    WHERE w.id = destination.workspace_id AND w.deleted_at IS NULL FOR SHARE;
    IF NOT FOUND THEN EXIT capture; END IF;
    PERFORM 1 FROM public.projects p
    WHERE p.id = destination.project_id AND p.workspace_id = destination.workspace_id
      AND p.archived_at IS NULL FOR SHARE;
    IF NOT FOUND THEN EXIT capture; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.resolve_intake_alias(recipient) active WHERE active.alias_id = destination.alias_id
    ) THEN EXIT capture; END IF;

    prefix := format('workspaces/%s/projects/%s/emails/%s', destination.workspace_id, destination.project_id, claimed_id);
    UPDATE public.inbound_emails e
    SET status = 'complete', metadata = message, raw_object_path = prefix || '/original.eml', completed_at = now()
    WHERE e.id = claimed_id AND e.alias_id = destination.alias_id AND e.status = 'processing';
    IF NOT FOUND THEN
      SELECT EXISTS (SELECT 1 FROM public.inbound_emails e
        WHERE e.id = claimed_id AND e.alias_id = destination.alias_id AND e.status = 'complete') INTO completed;
      EXIT capture;
    END IF;

    IF jsonb_typeof(parts) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Attachment metadata must be an array' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.inbound_email_attachments
      (email_id, part_index, object_path, file_name, content_type, byte_size, content_id, disposition)
    SELECT claimed_id, part.part_index, prefix || '/attachments/' || part.part_index, part.file_name,
      part.content_type, part.byte_size, part.content_id, part.disposition
    FROM jsonb_to_recordset(parts) AS part(part_index int, file_name text, content_type text,
      byte_size bigint, content_id text, disposition text);
    completed := true;
  END capture;

  PERFORM set_config('app.workspace_id', previous_workspace, true);
  RETURN completed;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON public.project_email_aliases, public.project_email_alias_events, public.inbound_emails,
  public.inbound_email_attachments FROM PUBLIC, specai_auth_writer, specai_core_writer, specai_ingestion_writer;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_intake_alias(text), public.claim_intake_email(text, text, text),
  public.complete_intake_email(text, uuid, jsonb, jsonb) FROM PUBLIC, specai_auth_writer, specai_core_writer;
--> statement-breakpoint
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON public.project_email_aliases, public.project_email_alias_events,
        public.inbound_emails, public.inbound_email_attachments FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON FUNCTION public.resolve_intake_alias(text),
        public.claim_intake_email(text, text, text), public.complete_intake_email(text, uuid, jsonb, jsonb)
        FROM %I', api_role);
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_intake_alias(text), public.claim_intake_email(text, text, text),
  public.complete_intake_email(text, uuid, jsonb, jsonb) TO specai_ingestion_writer;
--> statement-breakpoint
ALTER FUNCTION public.resolve_intake_alias(text) OWNER TO specai_ingestion_db;
--> statement-breakpoint
ALTER FUNCTION public.claim_intake_email(text, text, text) OWNER TO specai_ingestion_db;
--> statement-breakpoint
ALTER FUNCTION public.complete_intake_email(text, uuid, jsonb, jsonb) OWNER TO specai_ingestion_db;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM specai_ingestion_db;
