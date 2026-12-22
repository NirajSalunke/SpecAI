CREATE TABLE rbac.owner_bootstraps (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id)
);
--> statement-breakpoint
-- Existing workspaces can use the optional reviewed backfill. Only new workspaces bootstrap on sync.
LOCK TABLE public.workspaces, public.workspace_memberships IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
INSERT INTO rbac.owner_bootstraps (workspace_id) SELECT id FROM public.workspaces;
--> statement-breakpoint
ALTER TABLE rbac.owner_bootstraps ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT INSERT ON rbac.owner_bootstraps TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT (created_by_clerk_user_id) ON public.workspaces TO specai_rbac_executor;
--> statement-breakpoint
CREATE POLICY rbac_owner_bootstrap_insert ON rbac.owner_bootstraps FOR INSERT TO specai_rbac_executor
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT CREATE ON SCHEMA rbac TO specai_rbac_executor;
--> statement-breakpoint
CREATE FUNCTION rbac.bootstrap_workspace_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  target_workspace uuid;
  candidate uuid;
  owner_role uuid;
  previous_scope text;
BEGIN
  IF TG_TABLE_NAME = 'workspaces' THEN target_workspace := NEW.id;
  ELSE target_workspace := NEW.workspace_id;
  END IF;
  previous_scope := current_setting('app.workspace_id', true);
  PERFORM set_config('app.workspace_id', target_workspace::text, true);
  IF rbac.lock_workspace(target_workspace) THEN
    SELECT m.id, r.id INTO candidate, owner_role FROM public.workspaces w
    JOIN public.workspace_memberships m ON m.workspace_id = w.id AND m.clerk_user_id = w.created_by_clerk_user_id
    JOIN rbac.roles r ON r.workspace_id = w.id AND r.kind = 'owner'
    WHERE w.id = target_workspace AND w.deleted_at IS NULL AND m.deleted_at IS NULL;
    IF candidate IS NOT NULL THEN
      INSERT INTO rbac.owner_bootstraps(workspace_id) VALUES (target_workspace) ON CONFLICT DO NOTHING;
      IF FOUND THEN
        INSERT INTO rbac.assignments(workspace_id, membership_id, role_id, role_kind, scope_type)
        VALUES (target_workspace, candidate, owner_role, 'owner', 'all')
        ON CONFLICT (workspace_id, membership_id, role_id, scope_type) DO NOTHING;
        IF FOUND THEN
          INSERT INTO rbac.audit_events(workspace_id, action, target_id, next_state, source)
          VALUES (target_workspace, 'grant_owner', candidate, jsonb_build_object('membershipId', candidate), 'workspace_creator');
        END IF;
      END IF;
    END IF;
  END IF;
  PERFORM set_config('app.workspace_id', coalesce(previous_scope, ''), true);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER workspace_bootstrap_rbac_owner AFTER UPDATE OF created_by_clerk_user_id ON public.workspaces
  FOR EACH ROW WHEN (OLD.created_by_clerk_user_id IS DISTINCT FROM NEW.created_by_clerk_user_id)
  EXECUTE FUNCTION rbac.bootstrap_workspace_owner();
--> statement-breakpoint
CREATE TRIGGER membership_bootstrap_rbac_owner AFTER INSERT OR UPDATE OF deleted_at ON public.workspace_memberships
  FOR EACH ROW EXECUTE FUNCTION rbac.bootstrap_workspace_owner();
--> statement-breakpoint
DO $$
DECLARE role_name text;
BEGIN
  REVOKE ALL ON FUNCTION rbac.bootstrap_workspace_owner() FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role',
    'specai_auth_writer','specai_core_writer','specai_ingestion_writer'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION rbac.bootstrap_workspace_owner() FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON rbac.owner_bootstraps FROM %I', role_name);
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION rbac.bootstrap_workspace_owner() OWNER TO specai_rbac_executor;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA rbac FROM specai_rbac_executor;
