DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'specai_email_lifecycle') THEN
    CREATE ROLE specai_email_lifecycle NOLOGIN NOBYPASSRLS;
  END IF;
END;
$$;
--> statement-breakpoint
GRANT specai_email_lifecycle TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA public TO specai_email_lifecycle;
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "email_alias_code" text;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_email_alias_code_unique" UNIQUE("email_alias_code");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "project_email_alias_code_format" CHECK ("projects"."email_alias_code" ~ '^[0-9a-f]{16}$');--> statement-breakpoint
CREATE POLICY "email_lifecycle_event_append" ON "project_email_alias_events" AS PERMISSIVE FOR INSERT TO "specai_email_lifecycle" WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "email_lifecycle_alias_access" ON "project_email_aliases" AS PERMISSIVE FOR ALL TO "specai_email_lifecycle" USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "email_lifecycle_project_read" ON "projects" AS PERMISSIVE FOR SELECT TO "specai_email_lifecycle" USING (workspace_id = (SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "email_lifecycle_project_update" ON "projects" AS PERMISSIVE FOR UPDATE TO "specai_email_lifecycle" USING (workspace_id = (SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid)) WITH CHECK (workspace_id = (SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "email_lifecycle_workspace_read" ON "workspaces" AS PERMISSIVE FOR SELECT TO "specai_email_lifecycle" USING (id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "email_lifecycle_workspace_lock" ON "workspaces" AS PERMISSIVE FOR UPDATE TO "specai_email_lifecycle" USING (id = nullif(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (false);
--> statement-breakpoint
GRANT SELECT (id, name, slug, deleted_at), UPDATE (id) ON public.workspaces TO specai_email_lifecycle;
--> statement-breakpoint
GRANT SELECT (id, workspace_id, name, archived_at, email_alias_code), UPDATE (email_alias_code)
  ON public.projects TO specai_email_lifecycle;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (is_primary, disabled_at) ON public.project_email_aliases TO specai_email_lifecycle;
--> statement-breakpoint
GRANT INSERT ON public.project_email_alias_events TO specai_email_lifecycle;
--> statement-breakpoint
CREATE FUNCTION public.intake_address_slug(value text)
RETURNS text LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT nullif(trim(both '-' from left(
    trim(both '-' from regexp_replace(lower(value COLLATE "C"), '[^a-z0-9]+', '-', 'g')), 22
  )), '')
$$;
--> statement-breakpoint
CREATE FUNCTION public.lock_project_email_workspace(target_workspace uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF target_workspace IS DISTINCT FROM nullif(current_setting('app.workspace_id', true), '')::uuid THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM public.workspaces w WHERE w.id = target_workspace AND w.deleted_at IS NULL FOR SHARE;
  RETURN FOUND;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.project_primary_email(target_project uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.address
  FROM public.project_email_aliases a
  JOIN public.projects p ON p.id = a.project_id AND p.workspace_id = a.workspace_id
  JOIN public.workspaces w ON w.id = a.workspace_id
  WHERE a.project_id = target_project AND a.is_primary AND a.disabled_at IS NULL
    AND p.archived_at IS NULL AND w.deleted_at IS NULL
$$;
--> statement-breakpoint
CREATE FUNCTION public.record_project_email_alias_event(
  target_workspace uuid, target_project uuid, event_action text, previous_alias uuid, next_alias uuid
)
RETURNS void LANGUAGE sql
SET search_path = pg_catalog, pg_temp
AS $$
  INSERT INTO public.project_email_alias_events
    (workspace_id, project_id, action, previous_alias_id, next_alias_id, source, source_id, actor_id)
  VALUES (target_workspace, target_project, event_action, previous_alias, next_alias,
    coalesce(nullif(current_setting('app.alias_source', true), ''), 'database_write'),
    coalesce(nullif(current_setting('app.alias_source_id', true), ''), session_user || ':' || gen_random_uuid()::text),
    nullif(current_setting('app.alias_actor_id', true), ''))
$$;
--> statement-breakpoint
CREATE FUNCTION public.sync_project_email_alias(target_workspace uuid, target_project uuid, event_action text)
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
      || '.' || workspace_slug || '.' || code || '@ingest.spec-ai.runs-on.dev';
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
CREATE FUNCTION public.disable_project_email_aliases(target_workspace uuid, target_project uuid, event_action text)
RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  disabled record;
BEGIN
  FOR disabled IN
    UPDATE public.project_email_aliases a SET is_primary = false, disabled_at = now()
    WHERE a.workspace_id = target_workspace AND a.disabled_at IS NULL
      AND (target_project IS NULL OR a.project_id = target_project)
    RETURNING a.project_id, a.id
  LOOP
    PERFORM public.record_project_email_alias_event(target_workspace, disabled.project_id, event_action, disabled.id, NULL);
  END LOOP;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.on_project_email_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  previous_workspace text := coalesce(current_setting('app.workspace_id', true), '');
BEGIN
  PERFORM set_config('app.workspace_id', NEW.workspace_id::text, true);
  IF public.lock_project_email_workspace(NEW.workspace_id) THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.sync_project_email_alias(NEW.workspace_id, NEW.id, 'created');
    ELSIF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
      PERFORM public.disable_project_email_aliases(NEW.workspace_id, NEW.id, 'project_archived');
    ELSIF NEW.archived_at IS NULL AND NEW.name IS DISTINCT FROM OLD.name THEN
      PERFORM public.sync_project_email_alias(NEW.workspace_id, NEW.id, 'project_renamed');
    END IF;
  END IF;
  PERFORM set_config('app.workspace_id', previous_workspace, true);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.on_workspace_email_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  previous_workspace text := coalesce(current_setting('app.workspace_id', true), '');
  project_id uuid;
BEGIN
  PERFORM set_config('app.workspace_id', NEW.id::text, true);
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    PERFORM public.disable_project_email_aliases(NEW.id, NULL, 'workspace_deleted');
  ELSIF NEW.deleted_at IS NULL AND (
    NEW.name IS DISTINCT FROM OLD.name OR
    coalesce(public.intake_address_slug(NEW.name), public.intake_address_slug(NEW.slug), 'workspace') IS DISTINCT FROM
    coalesce(public.intake_address_slug(OLD.name), public.intake_address_slug(OLD.slug), 'workspace')
  ) THEN
    FOR project_id IN SELECT p.id FROM public.projects p
      WHERE p.workspace_id = NEW.id AND p.archived_at IS NULL ORDER BY p.id
    LOOP
      PERFORM public.sync_project_email_alias(NEW.id, project_id, 'workspace_renamed');
    END LOOP;
  END IF;
  PERFORM set_config('app.workspace_id', previous_workspace, true);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER projects_email_lifecycle AFTER INSERT OR UPDATE OF name, archived_at ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.on_project_email_lifecycle();
--> statement-breakpoint
CREATE TRIGGER workspaces_email_lifecycle AFTER UPDATE ON public.workspaces
  FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name OR OLD.slug IS DISTINCT FROM NEW.slug
    OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at)
  EXECUTE FUNCTION public.on_workspace_email_lifecycle();
--> statement-breakpoint
-- Backfill under the same workspace lock. Already assigned projects are preserved.
DO $$
DECLARE
  target_workspace uuid;
  target_project uuid;
BEGIN
  FOR target_workspace IN SELECT id FROM public.workspaces WHERE deleted_at IS NULL ORDER BY id LOOP
    PERFORM set_config('app.workspace_id', target_workspace::text, true);
    IF public.lock_project_email_workspace(target_workspace) THEN
      FOR target_project IN SELECT p.id FROM public.projects p
        WHERE p.workspace_id = target_workspace AND p.archived_at IS NULL ORDER BY p.id
      LOOP
        PERFORM public.sync_project_email_alias(target_workspace, target_project, 'backfilled');
      END LOOP;
    END IF;
  END LOOP;
  PERFORM set_config('app.workspace_id', '', true);
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  routine text;
  role_name text;
BEGIN
  FOREACH routine IN ARRAY ARRAY[
    'intake_address_slug(text)', 'lock_project_email_workspace(uuid)', 'project_primary_email(uuid)',
    'record_project_email_alias_event(uuid,uuid,text,uuid,uuid)', 'sync_project_email_alias(uuid,uuid,text)',
    'disable_project_email_aliases(uuid,uuid,text)', 'on_project_email_lifecycle()', 'on_workspace_email_lifecycle()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', routine);
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'specai_auth_writer',
      'specai_core_writer', 'specai_ingestion_writer'] LOOP
      IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM %I', routine, role_name);
      END IF;
    END LOOP;
    IF routine IN ('lock_project_email_workspace(uuid)', 'project_primary_email(uuid)') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO specai_core_writer', routine);
    END IF;
    EXECUTE format('ALTER FUNCTION public.%s OWNER TO specai_email_lifecycle', routine);
  END LOOP;
END;
$$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM specai_email_lifecycle;
