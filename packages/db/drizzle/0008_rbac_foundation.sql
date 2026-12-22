-- Phase 1 keeps these objects private and leaves every member unassigned.
-- This private schema is managed by SQL migrations.
CREATE SCHEMA rbac;
--> statement-breakpoint
REVOKE ALL ON SCHEMA rbac FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role',
    'specai_auth_writer', 'specai_core_writer', 'specai_ingestion_writer'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA rbac FROM %I', role_name);
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'specai_rbac_seed') THEN
    CREATE ROLE specai_rbac_seed NOLOGIN NOBYPASSRLS;
  END IF;
END;
$$;
--> statement-breakpoint
GRANT specai_rbac_seed TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
ALTER TABLE public.workspace_memberships ADD CONSTRAINT workspace_memberships_workspace_id_unique
  UNIQUE (workspace_id, id);
--> statement-breakpoint
CREATE TABLE rbac.permissions (
  key text PRIMARY KEY,
  label text NOT NULL CHECK (btrim(label) <> ''),
  scope_type text NOT NULL CHECK (scope_type IN ('workspace', 'project')),
  group_key text NOT NULL CHECK (btrim(group_key) <> ''),
  available boolean NOT NULL DEFAULT true,
  CHECK (key ~ '^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE rbac.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  kind text NOT NULL DEFAULT 'custom' CHECK (kind IN ('owner', 'viewer', 'custom')),
  archived_at timestamptz,
  UNIQUE (workspace_id, id, kind),
  CHECK (kind = 'custom' OR archived_at IS NULL),
  CHECK (kind = 'custom' OR (kind = 'owner' AND name = 'Owner') OR (kind = 'viewer' AND name = 'Viewer'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX rbac_role_workspace_name ON rbac.roles (workspace_id, lower(name));
--> statement-breakpoint
CREATE UNIQUE INDEX rbac_role_workspace_builtin ON rbac.roles (workspace_id, kind) WHERE kind <> 'custom';
--> statement-breakpoint
CREATE TABLE rbac.role_permissions (
  workspace_id uuid NOT NULL,
  role_id uuid NOT NULL,
  role_kind text NOT NULL,
  permission_key text NOT NULL REFERENCES rbac.permissions (key),
  PRIMARY KEY (workspace_id, role_id, permission_key),
  FOREIGN KEY (workspace_id, role_id, role_kind) REFERENCES rbac.roles (workspace_id, id, kind),
  CHECK (role_kind = 'custom' OR (role_kind = 'viewer' AND permission_key = 'project:read'))
);
--> statement-breakpoint
CREATE TABLE rbac.assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  role_id uuid NOT NULL,
  role_kind text NOT NULL,
  scope_type text NOT NULL CHECK (scope_type IN ('all', 'selected')),
  UNIQUE (workspace_id, id, scope_type),
  UNIQUE (workspace_id, membership_id, role_id, scope_type),
  FOREIGN KEY (workspace_id, membership_id) REFERENCES public.workspace_memberships (workspace_id, id),
  FOREIGN KEY (workspace_id, role_id, role_kind) REFERENCES rbac.roles (workspace_id, id, kind),
  CHECK (role_kind <> 'owner' OR scope_type = 'all')
);
--> statement-breakpoint
CREATE TABLE rbac.assignment_projects (
  workspace_id uuid NOT NULL,
  assignment_id uuid NOT NULL,
  project_id uuid NOT NULL,
  scope_type text NOT NULL DEFAULT 'selected' CHECK (scope_type = 'selected'),
  PRIMARY KEY (workspace_id, assignment_id, project_id),
  FOREIGN KEY (workspace_id, assignment_id, scope_type)
    REFERENCES rbac.assignments (workspace_id, id, scope_type) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, project_id) REFERENCES public.projects (workspace_id, id)
);
--> statement-breakpoint
CREATE INDEX rbac_assignment_project_lookup ON rbac.assignment_projects (workspace_id, project_id, assignment_id);
--> statement-breakpoint
CREATE TABLE rbac.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id),
  actor_membership_id uuid,
  action text NOT NULL CHECK (btrim(action) <> ''),
  target_id uuid NOT NULL,
  previous_state jsonb,
  next_state jsonb,
  source text NOT NULL CHECK (btrim(source) <> ''),
  source_id text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, actor_membership_id) REFERENCES public.workspace_memberships (workspace_id, id)
);
--> statement-breakpoint
CREATE INDEX rbac_workspace_audit_time ON rbac.audit_events (workspace_id, recorded_at DESC, id);
--> statement-breakpoint
ALTER TABLE rbac.permissions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE rbac.roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE rbac.role_permissions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE rbac.assignments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE rbac.assignment_projects ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE rbac.audit_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO rbac.permissions (key, label, scope_type, group_key, available) VALUES
  ('project:read', 'Read', 'project', 'projects', true),
  ('project:change', 'Change', 'project', 'projects', true),
  ('project:create', 'Create projects', 'workspace', 'workspace', true),
  ('project:email_intake', 'Email intake', 'project', 'email', false);
--> statement-breakpoint
-- Existing workspaces get definitions only, including those without an active member.
WITH seeded AS (
  INSERT INTO rbac.roles (workspace_id, name, kind)
  SELECT workspace.id, role.name, role.kind
  FROM public.workspaces workspace
  CROSS JOIN (VALUES ('Owner', 'owner'), ('Viewer', 'viewer')) AS role(name, kind)
  RETURNING workspace_id, id, kind
)
INSERT INTO rbac.role_permissions (workspace_id, role_id, role_kind, permission_key)
SELECT workspace_id, id, kind, 'project:read' FROM seeded WHERE kind = 'viewer';
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA rbac TO specai_rbac_seed;
--> statement-breakpoint
GRANT INSERT (workspace_id, name, kind), SELECT (workspace_id, id, kind)
  ON rbac.roles TO specai_rbac_seed;
--> statement-breakpoint
GRANT INSERT (workspace_id, role_id, role_kind, permission_key)
  ON rbac.role_permissions TO specai_rbac_seed;
--> statement-breakpoint
CREATE POLICY seed_builtin_role_insert ON rbac.roles FOR INSERT TO specai_rbac_seed
  WITH CHECK (kind IN ('owner', 'viewer'));
--> statement-breakpoint
CREATE POLICY seed_builtin_role_select ON rbac.roles FOR SELECT TO specai_rbac_seed
  USING (kind IN ('owner', 'viewer'));
--> statement-breakpoint
CREATE POLICY seed_viewer_permission ON rbac.role_permissions FOR INSERT TO specai_rbac_seed
  WITH CHECK (role_kind = 'viewer' AND permission_key = 'project:read');
--> statement-breakpoint
CREATE FUNCTION rbac.on_workspace_created() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  WITH seeded AS (
    INSERT INTO rbac.roles (workspace_id, name, kind)
    VALUES (NEW.id, 'Owner', 'owner'), (NEW.id, 'Viewer', 'viewer')
    ON CONFLICT DO NOTHING
    RETURNING workspace_id, id, kind
  )
  INSERT INTO rbac.role_permissions (workspace_id, role_id, role_kind, permission_key)
  SELECT workspace_id, id, kind, 'project:read' FROM seeded WHERE kind = 'viewer';
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER workspace_seed_rbac_roles AFTER INSERT ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION rbac.on_workspace_created();
--> statement-breakpoint
REVOKE ALL ON FUNCTION rbac.on_workspace_created() FROM PUBLIC;
--> statement-breakpoint
-- Admin-only proposal from the current mirror. Phase 3 must refresh it from Clerk,
-- diff and approve a snapshot before applying any assignments.
CREATE VIEW rbac.legacy_backfill_candidates WITH (security_invoker = true) AS
SELECT workspace.id AS workspace_id, membership.id AS membership_id,
  membership.clerk_membership_id, membership.clerk_updated_at,
  membership.role AS current_clerk_role, role.id AS proposed_role_id,
  role.kind AS proposed_role_kind, 'all'::text AS scope_type
FROM public.workspaces workspace
JOIN public.workspace_memberships membership ON membership.workspace_id = workspace.id
LEFT JOIN rbac.roles role ON role.workspace_id = workspace.id AND role.kind = CASE
  WHEN membership.role IN ('admin', 'org:admin') THEN 'owner'
  WHEN membership.role IN ('member', 'org:member') THEN 'viewer'
  ELSE NULL
END
WHERE workspace.deleted_at IS NULL AND membership.deleted_at IS NULL;
--> statement-breakpoint
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role',
    'specai_auth_writer', 'specai_core_writer', 'specai_ingestion_writer'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA rbac FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA rbac FROM %I', role_name);
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
-- Revoke the creator's default grants before the restricted role owns the function.
ALTER FUNCTION rbac.on_workspace_created() OWNER TO specai_rbac_seed;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA rbac FROM specai_rbac_seed;
