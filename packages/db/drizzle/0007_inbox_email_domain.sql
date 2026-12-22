-- Keep the lifecycle role and trigger permissions from migration 0006.
LOCK TABLE public.workspaces, public.projects IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
GRANT CREATE ON SCHEMA public TO specai_email_lifecycle;
--> statement-breakpoint
SET LOCAL ROLE specai_email_lifecycle;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.sync_project_email_alias(target_workspace uuid, target_project uuid, event_action text)
RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  project_data record;
  project_slug text;
  workspace_slug text;
  code text;
  random_hex text;
  constraint_name_hit text;
  candidate_address text;
  previous_alias uuid;
  next_alias uuid;
  candidate_suffix text;
BEGIN
  SELECT p.name AS project_name, p.email_alias_code, w.name AS workspace_name, w.slug AS clerk_slug
    INTO project_data
  FROM public.projects p JOIN public.workspaces w ON w.id = p.workspace_id
  WHERE p.id = target_project AND w.id = target_workspace
    AND p.archived_at IS NULL AND w.deleted_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT a.id INTO previous_alias FROM public.project_email_aliases a
  WHERE a.workspace_id = target_workspace AND a.project_id = target_project AND a.is_primary;
  IF event_action = 'backfilled' AND previous_alias IS NOT NULL THEN RETURN; END IF;

  code := project_data.email_alias_code;
  IF code IS NULL THEN
    FOR attempt IN 1..8 LOOP
      random_hex := replace(gen_random_uuid()::text, '-', '');
      code := left(random_hex, 8) || right(random_hex, 8);
      BEGIN
        UPDATE public.projects SET email_alias_code = code
        WHERE id = target_project AND workspace_id = target_workspace;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS constraint_name_hit = CONSTRAINT_NAME;
        IF constraint_name_hit IS DISTINCT FROM 'projects_email_alias_code_unique' OR attempt = 8 THEN RAISE; END IF;
      END;
    END LOOP;
  END IF;

  project_slug := coalesce(public.intake_address_slug(project_data.project_name), 'project');
  workspace_slug := coalesce(public.intake_address_slug(project_data.workspace_name),
    public.intake_address_slug(project_data.clerk_slug), 'workspace');
  FOR attempt IN 1..99 LOOP
    candidate_suffix := CASE WHEN attempt = 1 THEN '' ELSE '-' || attempt::text END;
    candidate_address := rtrim(left(project_slug, 22 - length(candidate_suffix)), '-') || candidate_suffix
      || '.' || workspace_slug || '.' || code || '@inbox-specai.runs-on.dev';
    SELECT a.id INTO next_alias FROM public.project_email_aliases a
    WHERE a.workspace_id = target_workspace AND a.project_id = target_project
      AND a.address = candidate_address AND a.disabled_at IS NULL;
    IF next_alias IS NOT NULL THEN EXIT; END IF;

    INSERT INTO public.project_email_aliases (workspace_id, project_id, address)
    VALUES (target_workspace, target_project, candidate_address)
    ON CONFLICT ON CONSTRAINT project_email_alias_address_unique DO NOTHING
    RETURNING id INTO next_alias;
    IF next_alias IS NOT NULL THEN EXIT; END IF;
  END LOOP;
  IF next_alias IS NULL THEN RAISE EXCEPTION 'Could not allocate project intake address'; END IF;

  IF next_alias IS DISTINCT FROM previous_alias THEN
    UPDATE public.project_email_aliases SET is_primary = false WHERE id = previous_alias;
    UPDATE public.project_email_aliases SET is_primary = true WHERE id = next_alias;
  END IF;
  PERFORM public.record_project_email_alias_event(target_workspace, target_project, event_action, previous_alias, next_alias);
END;
$$;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM specai_email_lifecycle;
--> statement-breakpoint
-- Keep legacy addresses and their IDs for audit and existing email links.
DO $$
DECLARE
  target_workspace uuid;
  target_project uuid;
BEGIN
  PERFORM set_config('app.alias_source', 'migration', true);
  PERFORM set_config('app.alias_source_id', '0007_inbox_email_domain', true);
  PERFORM set_config('app.alias_actor_id', '', true);
  FOR target_workspace IN SELECT id FROM public.workspaces WHERE deleted_at IS NULL ORDER BY id LOOP
    SET LOCAL ROLE specai_email_lifecycle;
    PERFORM set_config('app.workspace_id', target_workspace::text, true);
    FOR target_project IN
      SELECT p.id FROM public.projects p
      JOIN public.project_email_aliases a ON a.workspace_id = p.workspace_id AND a.project_id = p.id
      WHERE p.workspace_id = target_workspace AND p.archived_at IS NULL AND a.is_primary
        AND split_part(a.address, '@', 2) = 'ingest.spec-ai.runs-on.dev'
      ORDER BY p.id
    LOOP
      PERFORM public.sync_project_email_alias(target_workspace, target_project, 'domain_changed');
    END LOOP;
    RESET ROLE;
  END LOOP;
  PERFORM set_config('app.workspace_id', '', true);
  PERFORM set_config('app.alias_source', '', true);
  PERFORM set_config('app.alias_source_id', '', true);
END;
$$;
