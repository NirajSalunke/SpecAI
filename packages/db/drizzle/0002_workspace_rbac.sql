CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_by_clerk_user_id" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp (3) with time zone,
	CONSTRAINT "project_name_length" CHECK (char_length("projects"."name") between 1 and 80),
	CONSTRAINT "project_description_length" CHECK (char_length("projects"."description") <= 280)
);
--> statement-breakpoint
ALTER TABLE "projects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"clerk_membership_id" text NOT NULL,
	"clerk_user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"clerk_updated_at" timestamp (3) with time zone NOT NULL,
	"clerk_event_at" timestamp (3) with time zone NOT NULL,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "workspace_memberships_clerk_membership_id_unique" UNIQUE("clerk_membership_id")
);
--> statement-breakpoint
ALTER TABLE "workspace_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspace_webhook_events" (
	"svix_id" text PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"clerk_org_id" text NOT NULL,
	"clerk_subject_id" text NOT NULL,
	"event_at" timestamp (3) with time zone NOT NULL,
	"received_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp (3) with time zone,
	"status" text NOT NULL,
	"error" text,
	CONSTRAINT "workspace_webhook_status" CHECK ("workspace_webhook_events"."status" in ('pending','processed','failed'))
);
--> statement-breakpoint
ALTER TABLE "workspace_webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_org_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text,
	"image_url" text,
	"created_by_clerk_user_id" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"clerk_updated_at" timestamp (3) with time zone NOT NULL,
	"clerk_event_at" timestamp (3) with time zone NOT NULL,
	"deleted_at" timestamp (3) with time zone,
	CONSTRAINT "workspaces_clerk_org_id_unique" UNIQUE("clerk_org_id"),
	CONSTRAINT "workspace_clerk_org_id" CHECK (starts_with("workspaces"."clerk_org_id", 'org_'))
);
--> statement-breakpoint
ALTER TABLE "workspaces" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "projects_workspace_created" ON "projects" USING btree ("workspace_id","created_at") WHERE "projects"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "workspace_memberships_workspace_user" ON "workspace_memberships" USING btree ("workspace_id","clerk_user_id");--> statement-breakpoint
CREATE INDEX "workspace_webhook_tombstones" ON "workspace_webhook_events" USING btree ("clerk_org_id","clerk_subject_id") WHERE "workspace_webhook_events"."status" = 'processed' and "workspace_webhook_events"."event_type" in ('organization.deleted', 'organizationMembership.deleted');--> statement-breakpoint
CREATE POLICY "core_project_access" ON "projects" AS PERMISSIVE FOR ALL TO "specai_core_writer" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "auth_workspace_membership_access" ON "workspace_memberships" AS PERMISSIVE FOR ALL TO "specai_auth_writer" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "auth_workspace_webhook_access" ON "workspace_webhook_events" AS PERMISSIVE FOR ALL TO "specai_auth_writer" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "auth_workspace_access" ON "workspaces" AS PERMISSIVE FOR ALL TO "specai_auth_writer" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "core_workspace_read" ON "workspaces" AS PERMISSIVE FOR SELECT TO "specai_core_writer" USING (true);
--> statement-breakpoint
REVOKE ALL ON public.workspaces, public.workspace_memberships, public.workspace_webhook_events, public.projects
  FROM PUBLIC, specai_auth_writer, specai_core_writer;
--> statement-breakpoint
-- Supabase may grant privileges through default ACLs on new tables.
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE ALL ON public.workspaces, public.workspace_memberships, public.workspace_webhook_events, public.projects FROM %I',
        api_role
      );
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.workspaces, public.workspace_memberships, public.workspace_webhook_events
  TO specai_auth_writer;
--> statement-breakpoint
GRANT SELECT ON public.workspaces TO specai_core_writer;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.projects TO specai_core_writer;
