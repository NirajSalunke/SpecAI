-- Operator rollback. Stop workspace writers before running.
BEGIN;

LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations)
       IS DISTINCT FROM 1797157257361
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797157257361) <> 1 THEN
    RAISE EXCEPTION 'Expected 0003_workspace_active_membership to be the latest applied migration';
  END IF;
END $$;

DROP INDEX public.workspace_memberships_active_workspace_user;
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797157257361;

COMMIT;
