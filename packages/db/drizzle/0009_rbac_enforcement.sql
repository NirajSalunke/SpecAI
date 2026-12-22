DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'specai_rbac_executor') THEN
    CREATE ROLE specai_rbac_executor NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT specai_rbac_executor TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA rbac TO specai_rbac_executor;
--> statement-breakpoint
GRANT USAGE ON SCHEMA rbac TO specai_auth_writer, specai_core_writer;
--> statement-breakpoint
GRANT SELECT ON rbac.permissions TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON rbac.roles TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON rbac.role_permissions, rbac.assignments, rbac.assignment_projects TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT, INSERT ON rbac.audit_events TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT (id, clerk_org_id, deleted_at) ON public.workspaces TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT (id, workspace_id, clerk_membership_id, clerk_user_id, deleted_at) ON public.workspace_memberships TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT (id, workspace_id, archived_at) ON public.projects TO specai_rbac_executor;
--> statement-breakpoint
GRANT INSERT (workspace_id, name, description, created_by_clerk_user_id) ON public.projects TO specai_rbac_executor;
--> statement-breakpoint
CREATE POLICY rbac_executor_catalog ON rbac.permissions FOR SELECT TO specai_rbac_executor USING (true);
--> statement-breakpoint
CREATE POLICY rbac_executor_workspace ON public.workspaces FOR SELECT TO specai_rbac_executor
  USING (id = nullif(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['public.workspace_memberships', 'public.projects', 'rbac.roles',
    'rbac.role_permissions', 'rbac.assignments', 'rbac.assignment_projects', 'rbac.audit_events'] LOOP
    EXECUTE format(
      'CREATE POLICY rbac_executor_scope ON %s TO specai_rbac_executor
       USING (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)
       WITH CHECK (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)', target);
  END LOOP;
END
$$;
--> statement-breakpoint
CREATE TYPE rbac.permission_decision AS (allowed boolean, granting_assignment_id uuid);
--> statement-breakpoint
CREATE FUNCTION rbac.evaluate_permission(p_workspace_id uuid, p_membership_id uuid, p_project_id uuid, p_permission_key text)
RETURNS rbac.permission_decision LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT ROW(true, a.id)::rbac.permission_decision
    FROM public.workspace_memberships m
    JOIN public.workspaces w ON w.id = m.workspace_id
    JOIN rbac.assignments a ON a.workspace_id = m.workspace_id AND a.membership_id = m.id
    JOIN rbac.roles r ON r.workspace_id = a.workspace_id AND r.id = a.role_id
    LEFT JOIN rbac.permissions permission ON permission.key = p_permission_key
    WHERE m.workspace_id = p_workspace_id AND m.id = p_membership_id AND m.deleted_at IS NULL
      AND w.deleted_at IS NULL AND r.archived_at IS NULL
      AND (
        (p_permission_key = 'workspace:own' AND p_project_id IS NULL AND a.role_kind = 'owner')
        OR (
          permission.available AND (
            (permission.scope_type = 'workspace' AND p_project_id IS NULL)
            OR (permission.scope_type = 'project' AND EXISTS (
              SELECT 1 FROM public.projects p
              WHERE p.workspace_id = p_workspace_id AND p.id = p_project_id AND p.archived_at IS NULL
            ) AND (a.scope_type = 'all' OR EXISTS (
              SELECT 1 FROM rbac.assignment_projects ap
              WHERE ap.workspace_id = a.workspace_id AND ap.assignment_id = a.id AND ap.project_id = p_project_id
            )))
          ) AND (a.role_kind = 'owner' OR (
            EXISTS (SELECT 1 FROM rbac.role_permissions rp
              WHERE rp.workspace_id = r.workspace_id AND rp.role_id = r.id AND rp.permission_key = p_permission_key)
            AND EXISTS (SELECT 1 FROM rbac.role_permissions rp
              WHERE rp.workspace_id = r.workspace_id AND rp.role_id = r.id AND rp.permission_key = 'project:read')
          ))
        )
      )
    ORDER BY (a.role_kind = 'owner') DESC, (a.scope_type = 'all') DESC, a.id LIMIT 1
  ), ROW(false, NULL::uuid)::rbac.permission_decision)
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.allowed_projects(p_workspace_id uuid, p_membership_id uuid, p_permission_key text)
RETURNS TABLE (project_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.id FROM public.projects p
  WHERE p.workspace_id = p_workspace_id AND p.archived_at IS NULL
    AND (rbac.evaluate_permission(p_workspace_id, p_membership_id, p.id, p_permission_key)).allowed
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.lock_workspace(p_workspace_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE org text;
BEGIN
  SELECT clerk_org_id INTO org FROM public.workspaces WHERE id = p_workspace_id AND deleted_at IS NULL;
  IF org IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(org, 0));
  RETURN true;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.create_project(p_workspace_id uuid, p_membership_id uuid, p_name text, p_description text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  decision rbac.permission_decision;
  project_id uuid;
BEGIN
  IF NOT rbac.lock_workspace(p_workspace_id) THEN RETURN NULL; END IF;
  decision := rbac.evaluate_permission(p_workspace_id, p_membership_id, NULL, 'project:create');
  IF NOT decision.allowed THEN RETURN NULL; END IF;
  INSERT INTO public.projects(workspace_id, name, description, created_by_clerk_user_id)
  SELECT workspace_id, p_name, p_description, clerk_user_id FROM public.workspace_memberships
  WHERE workspace_id = p_workspace_id AND id = p_membership_id AND deleted_at IS NULL
  RETURNING id INTO project_id;
  IF project_id IS NULL THEN RETURN NULL; END IF;
  INSERT INTO rbac.assignment_projects(workspace_id, assignment_id, project_id)
  SELECT workspace_id, id, project_id FROM rbac.assignments
  WHERE workspace_id = p_workspace_id AND membership_id = p_membership_id
    AND id = decision.granting_assignment_id AND scope_type = 'selected';
  IF FOUND THEN
    INSERT INTO rbac.audit_events(workspace_id, actor_membership_id, action, target_id, next_state, source)
    VALUES (p_workspace_id, p_membership_id, 'assignment.project_added', decision.granting_assignment_id,
      jsonb_build_object('projectId', project_id), 'project_create');
  END IF;
  RETURN project_id;
END;
$$;
--> statement-breakpoint

CREATE FUNCTION rbac.manage(
  p_workspace_id uuid, p_actor uuid, p_action text, p_member uuid, p_target uuid, p_input jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  target_id uuid := p_target;
  target_role rbac.roles%ROWTYPE;
  assignment rbac.assignments%ROWTYPE;
  prior jsonb;
  next_value jsonb;
  project_ids uuid[];
  permissions text[];
BEGIN
  IF NOT rbac.lock_workspace(p_workspace_id) THEN RAISE insufficient_privilege; END IF;
  IF NOT (rbac.evaluate_permission(p_workspace_id, p_actor, NULL, 'workspace:own')).allowed
    THEN RAISE insufficient_privilege; END IF;
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE invalid_parameter_value; END IF;

  IF p_action IN ('create_role', 'update_role', 'archive_role') THEN
    IF p_action <> 'create_role' THEN
      SELECT * INTO target_role FROM rbac.roles WHERE workspace_id = p_workspace_id
        AND id = p_target AND kind = 'custom' AND archived_at IS NULL;
      IF NOT FOUND THEN RAISE no_data_found; END IF;
      SELECT to_jsonb(target_role) || jsonb_build_object('permissions', coalesce(jsonb_agg(permission_key), '[]'::jsonb))
        INTO prior FROM rbac.role_permissions WHERE workspace_id = p_workspace_id AND role_id = p_target;
    END IF;
    IF p_action = 'archive_role' THEN
      IF EXISTS (SELECT 1 FROM rbac.assignments WHERE workspace_id = p_workspace_id AND role_id = p_target)
        THEN RAISE foreign_key_violation; END IF;
      UPDATE rbac.roles SET archived_at = now() WHERE workspace_id = p_workspace_id AND id = p_target
        RETURNING * INTO target_role;
    ELSE
      permissions := ARRAY(SELECT DISTINCT value FROM jsonb_array_elements_text(p_input->'permissions'));
      IF cardinality(permissions) > 0 AND EXISTS (
        SELECT 1 FROM unnest(permissions) requested(key) WHERE NOT EXISTS (
          SELECT 1 FROM rbac.permissions permission WHERE permission.key = requested.key AND permission.available
        )
      ) THEN RAISE check_violation; END IF;
      IF cardinality(permissions) > 0 AND NOT ('project:read' = ANY(permissions)) THEN RAISE check_violation; END IF;
      IF p_action = 'create_role' THEN
        INSERT INTO rbac.roles(workspace_id, name) VALUES (p_workspace_id, p_input->>'name') RETURNING * INTO target_role;
        target_id := target_role.id;
      ELSE
        UPDATE rbac.roles SET name = p_input->>'name' WHERE workspace_id = p_workspace_id AND id = p_target
          RETURNING * INTO target_role;
        DELETE FROM rbac.role_permissions WHERE workspace_id = p_workspace_id AND role_id = p_target;
      END IF;
      INSERT INTO rbac.role_permissions(workspace_id, role_id, role_kind, permission_key)
      SELECT p_workspace_id, target_id, 'custom', unnest(permissions);
    END IF;
    SELECT to_jsonb(target_role) || jsonb_build_object('permissions', coalesce(jsonb_agg(permission_key), '[]'::jsonb))
      INTO next_value FROM rbac.role_permissions WHERE workspace_id = p_workspace_id AND role_id = target_id;

  ELSIF p_action IN ('create_assignment', 'update_assignment', 'revoke_assignment', 'grant_owner', 'revoke_owner') THEN
    PERFORM 1 FROM public.workspace_memberships WHERE workspace_id = p_workspace_id AND id = p_member
      AND (deleted_at IS NULL OR p_action = 'revoke_assignment');
    IF NOT FOUND THEN RAISE no_data_found; END IF;

    IF p_action IN ('grant_owner', 'revoke_owner') THEN
      IF p_action = 'grant_owner' THEN
        INSERT INTO rbac.assignments(workspace_id, membership_id, role_id, role_kind, scope_type)
        SELECT p_workspace_id, p_member, id, kind, 'all' FROM rbac.roles WHERE workspace_id = p_workspace_id AND kind = 'owner'
        ON CONFLICT (workspace_id, membership_id, role_id, scope_type) DO NOTHING RETURNING * INTO assignment;
        IF NOT FOUND THEN
          SELECT * INTO STRICT assignment FROM rbac.assignments WHERE workspace_id = p_workspace_id
            AND membership_id = p_member AND role_kind = 'owner';
          RETURN to_jsonb(assignment);
        END IF;
        next_value := to_jsonb(assignment);
      ELSE
        SELECT * INTO STRICT assignment FROM rbac.assignments WHERE workspace_id = p_workspace_id
          AND membership_id = p_member AND role_kind = 'owner';
        IF NOT EXISTS (SELECT 1 FROM rbac.assignments a JOIN public.workspace_memberships m
          ON m.workspace_id = a.workspace_id AND m.id = a.membership_id
          WHERE a.workspace_id = p_workspace_id AND a.role_kind = 'owner'
            AND a.membership_id <> p_member AND m.deleted_at IS NULL) THEN RAISE check_violation; END IF;
        prior := to_jsonb(assignment);
        DELETE FROM rbac.assignments WHERE id = assignment.id;
      END IF;
      target_id := assignment.id;
    ELSE
      IF p_action <> 'create_assignment' THEN
        SELECT * INTO STRICT assignment FROM rbac.assignments WHERE workspace_id = p_workspace_id
          AND membership_id = p_member AND id = p_target AND role_kind <> 'owner';
        SELECT to_jsonb(assignment) || jsonb_build_object('project_ids', coalesce(jsonb_agg(project_id), '[]'::jsonb))
          INTO prior FROM rbac.assignment_projects WHERE workspace_id = p_workspace_id AND assignment_id = p_target;
        DELETE FROM rbac.assignments WHERE workspace_id = p_workspace_id AND id = p_target;
      END IF;
      IF p_action <> 'revoke_assignment' THEN
        SELECT * INTO STRICT target_role FROM rbac.roles WHERE workspace_id = p_workspace_id
          AND id = (p_input->>'roleId')::uuid AND kind <> 'owner' AND archived_at IS NULL;
        project_ids := ARRAY(SELECT DISTINCT value::uuid FROM jsonb_array_elements_text(p_input->'projectIds'));
        IF (p_input->>'scopeType' = 'all' AND cardinality(project_ids) > 0) OR EXISTS (
          SELECT 1 FROM unnest(project_ids) requested(id) WHERE NOT EXISTS (
            SELECT 1 FROM public.projects p WHERE p.workspace_id = p_workspace_id AND p.id = requested.id AND p.archived_at IS NULL
          )
        ) THEN RAISE check_violation; END IF;
        INSERT INTO rbac.assignments(id, workspace_id, membership_id, role_id, role_kind, scope_type)
        VALUES (coalesce(p_target, gen_random_uuid()), p_workspace_id, p_member, target_role.id,
          target_role.kind, p_input->>'scopeType') RETURNING * INTO assignment;
        target_id := assignment.id;
        INSERT INTO rbac.assignment_projects(workspace_id, assignment_id, project_id)
        SELECT p_workspace_id, target_id, unnest(project_ids);
        next_value := to_jsonb(assignment) || jsonb_build_object('project_ids', project_ids);
      END IF;
    END IF;
  ELSE
    RAISE invalid_parameter_value;
  END IF;
  INSERT INTO rbac.audit_events(workspace_id, actor_membership_id, action, target_id, previous_state, next_state, source)
  VALUES (p_workspace_id, p_actor, p_action, target_id, prior, next_value, 'auth_api');
  RETURN coalesce(next_value, prior);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.read_management(p_workspace_id uuid, p_actor uuid, p_view text, p_target uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.workspace_memberships m JOIN public.workspaces w ON w.id = m.workspace_id
    WHERE m.workspace_id = p_workspace_id AND m.id = p_actor AND m.deleted_at IS NULL AND w.deleted_at IS NULL
  ) THEN RAISE insufficient_privilege; END IF;
  IF p_view = 'effective_permissions' AND p_target = p_actor THEN NULL;
  ELSIF NOT (rbac.evaluate_permission(p_workspace_id, p_actor, NULL, 'workspace:own')).allowed
    THEN RAISE insufficient_privilege;
  END IF;
  CASE p_view
    WHEN 'roles' THEN
      SELECT jsonb_build_object(
        'catalog', (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.key) FROM rbac.permissions p),
        'roles', coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('permissions',
          coalesce((SELECT jsonb_agg(rp.permission_key ORDER BY rp.permission_key) FROM rbac.role_permissions rp
            WHERE rp.workspace_id = r.workspace_id AND rp.role_id = r.id), '[]'::jsonb))
          ORDER BY r.name), '[]'::jsonb))
        INTO result FROM rbac.roles r WHERE r.workspace_id = p_workspace_id AND r.archived_at IS NULL;
    WHEN 'members' THEN
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'clerkUserId', m.clerk_user_id)
        ORDER BY m.id), '[]'::jsonb) INTO result
        FROM public.workspace_memberships m WHERE m.workspace_id = p_workspace_id AND m.deleted_at IS NULL;
    WHEN 'assignments' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('project_ids', coalesce((
        SELECT jsonb_agg(ap.project_id ORDER BY ap.project_id) FROM rbac.assignment_projects ap
        WHERE ap.workspace_id = a.workspace_id AND ap.assignment_id = a.id), '[]'::jsonb))
        ORDER BY a.id), '[]'::jsonb) INTO result FROM rbac.assignments a
      JOIN public.workspace_memberships m ON m.workspace_id = a.workspace_id AND m.id = a.membership_id
      WHERE a.workspace_id = p_workspace_id AND m.deleted_at IS NULL;
    WHEN 'audit' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.recorded_at DESC, e.id DESC), '[]'::jsonb)
        INTO result FROM (SELECT * FROM rbac.audit_events WHERE workspace_id = p_workspace_id
          ORDER BY recorded_at DESC, id DESC LIMIT 100) e;
    WHEN 'effective_permissions' THEN
      IF NOT EXISTS (SELECT 1 FROM public.workspace_memberships WHERE workspace_id = p_workspace_id
        AND id = p_target AND deleted_at IS NULL) THEN RAISE no_data_found; END IF;
      SELECT jsonb_build_object(
        'owner', (rbac.evaluate_permission(p_workspace_id, p_target, NULL, 'workspace:own')).allowed,
        'workspace', (SELECT coalesce(jsonb_agg(p.key ORDER BY p.key), '[]'::jsonb)
          FROM rbac.permissions p WHERE p.scope_type = 'workspace'
          AND (rbac.evaluate_permission(p_workspace_id, p_target, NULL, p.key)).allowed),
        'projects', (SELECT coalesce(jsonb_object_agg(project_id, permissions), '{}'::jsonb) FROM (
          SELECT visible.project_id, jsonb_agg(p.key ORDER BY p.key) AS permissions
          FROM rbac.allowed_projects(p_workspace_id, p_target, 'project:read') visible
          CROSS JOIN rbac.permissions p WHERE p.scope_type = 'project'
            AND (rbac.evaluate_permission(p_workspace_id, p_target, visible.project_id, p.key)).allowed
          GROUP BY visible.project_id
        ) effective)
      ) INTO result;
    ELSE
      RAISE invalid_parameter_value;
  END CASE;
  RETURN result;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  routine text;
  role_name text;
  action text;
  entries text[] := ARRAY['create_role', 'update_role', 'archive_role', 'create_assignment',
    'update_assignment', 'revoke_assignment', 'grant_owner', 'revoke_owner'];
  routines text[] := ARRAY['evaluate_permission(uuid,uuid,uuid,text)', 'allowed_projects(uuid,uuid,text)',
    'lock_workspace(uuid)', 'create_project(uuid,uuid,text,text)',
    'manage(uuid,uuid,text,uuid,uuid,jsonb)', 'read_management(uuid,uuid,text,uuid)'];
BEGIN
  FOREACH action IN ARRAY entries LOOP
    EXECUTE format(
      'CREATE FUNCTION rbac.%I(uuid,uuid,uuid,uuid,jsonb) RETURNS jsonb
       LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS %L',
       action, format('SELECT rbac.manage($1,$2,%L,$3,$4,$5)', action));
    routines := array_append(routines, action || '(uuid,uuid,uuid,uuid,jsonb)');
  END LOOP;
  FOREACH routine IN ARRAY routines LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION rbac.%s FROM PUBLIC', routine);
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role',
      'specai_auth_writer','specai_core_writer','specai_ingestion_writer'] LOOP
      IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION rbac.%s FROM %I', routine, role_name);
      END IF;
    END LOOP;
    IF routine LIKE 'read_management(%' OR routine LIKE '%(uuid,uuid,uuid,uuid,jsonb)' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION rbac.%s TO specai_auth_writer', routine);
    ELSIF routine NOT LIKE 'manage(%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION rbac.%s TO specai_core_writer', routine);
    END IF;
    EXECUTE format('ALTER FUNCTION rbac.%s OWNER TO specai_rbac_executor', routine);
  END LOOP;
END
$$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA rbac FROM specai_rbac_executor;
