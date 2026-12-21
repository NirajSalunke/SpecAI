BEGIN;
LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.inbound_email_attachments, public.inbound_emails, public.project_email_alias_events,
  public.project_email_aliases IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations)
       IS DISTINCT FROM 1797869212549
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797869212549) <> 1 THEN
    RAISE EXCEPTION 'Expected 0005_email_ingestion to be the latest migration';
  END IF;
  IF EXISTS (SELECT FROM public.inbound_emails)
     OR EXISTS (SELECT FROM public.project_email_aliases)
     OR EXISTS (SELECT FROM public.project_email_alias_events) THEN
    RAISE EXCEPTION 'Email ingestion contains data. Preserve it before rolling back.';
  END IF;
END;
$$;
SET LOCAL ROLE specai_ingestion_db;
DROP FUNCTION public.complete_intake_email(text, uuid, jsonb, jsonb);
DROP FUNCTION public.claim_intake_email(text, text, text);
DROP FUNCTION public.resolve_intake_alias(text);
RESET ROLE;
DROP TABLE public.inbound_email_attachments, public.inbound_emails, public.project_email_alias_events,
  public.project_email_aliases;
DROP POLICY ingestion_workspace_read ON public.workspaces;
DROP POLICY ingestion_workspace_lock ON public.workspaces;
DROP POLICY ingestion_project_read ON public.projects;
DROP POLICY ingestion_project_lock ON public.projects;
REVOKE SELECT (id, deleted_at), UPDATE (id) ON public.workspaces FROM specai_ingestion_db;
REVOKE SELECT (id, workspace_id, archived_at), UPDATE (id) ON public.projects FROM specai_ingestion_db;
REVOKE USAGE ON SCHEMA public FROM specai_ingestion_db, specai_ingestion_writer;
ALTER TABLE public.projects DROP CONSTRAINT projects_workspace_id_id_unique;
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797869212549;
COMMIT;
