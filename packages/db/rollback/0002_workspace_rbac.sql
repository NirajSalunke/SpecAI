-- Operator rollback. Removes the four new tables and their data.
-- Run only with approval and after stopping writers to these tables.
BEGIN;

LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  -- Match the 0002 journal timestamp. Refuse to roll back past later migrations.
  IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations)
       IS DISTINCT FROM 1797089958167
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797089958167) <> 1 THEN
    RAISE EXCEPTION 'Expected 0002_workspace_rbac to be the latest applied migration';
  END IF;
END $$;

DROP TABLE public.projects, public.workspace_memberships, public.workspace_webhook_events, public.workspaces;
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797089958167;

COMMIT;
