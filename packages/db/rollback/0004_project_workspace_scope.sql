BEGIN;
LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations)
       IS DISTINCT FROM 1797161953806
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797161953806) <> 1 THEN
    RAISE EXCEPTION 'Expected 0004_project_workspace_scope to be the latest migration';
  END IF;
END $$;
ALTER POLICY core_project_access ON public.projects
  TO specai_core_writer USING (true) WITH CHECK (true);
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797161953806;
COMMIT;
