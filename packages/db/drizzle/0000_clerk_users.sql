-- Membership is assigned separately to the auth service's dedicated login.
CREATE ROLE specai_auth_writer NOLOGIN;
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"email" text NOT NULL,
	"first_name" text,
	"last_name" text,
	"username" text,
	"image_url" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_sign_in_at" timestamp (3) with time zone,
	"deleted_at" timestamp (3) with time zone,
	"clerk_updated_at" timestamp (3) with time zone NOT NULL,
	"clerk_event_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "users_clerk_user_id_unique" UNIQUE("clerk_user_id")
);
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"svix_id" text PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"clerk_user_id" text NOT NULL,
	"event_at" timestamp (3) with time zone NOT NULL,
	"received_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp (3) with time zone,
	"status" text NOT NULL,
	"error" text,
	CONSTRAINT "valid_delivery_status" CHECK ("webhook_events"."status" in ('pending','processed','failed'))
);
--> statement-breakpoint
ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "processed_clerk_deletions" ON "webhook_events" USING btree ("clerk_user_id") WHERE event_type = 'user.deleted' and status = 'processed';--> statement-breakpoint
CREATE POLICY "auth_user_access" ON "users" AS PERMISSIVE FOR ALL TO "specai_auth_writer" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "auth_delivery_access" ON "webhook_events" AS PERMISSIVE FOR ALL TO "specai_auth_writer" USING (true) WITH CHECK (true);
--> statement-breakpoint
REVOKE ALL ON public.users, public.webhook_events FROM PUBLIC;
--> statement-breakpoint
-- Supabase may grant privileges (including TRUNCATE) through default ACLs.
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON public.users, public.webhook_events FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO specai_auth_writer;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.users, public.webhook_events TO specai_auth_writer;
