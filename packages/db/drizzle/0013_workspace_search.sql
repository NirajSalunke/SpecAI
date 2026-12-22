GRANT SELECT (clerk_user_id, first_name, last_name, username, email, deleted_at)
  ON public.users TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT (name, description, updated_at) ON public.projects TO specai_rbac_executor;
--> statement-breakpoint
CREATE POLICY rbac_search_member_profiles ON public.users FOR SELECT TO specai_rbac_executor
  USING (deleted_at IS NULL AND EXISTS (
    SELECT FROM public.workspace_memberships m
    WHERE m.clerk_user_id = users.clerk_user_id AND m.deleted_at IS NULL
      AND m.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
  ));
--> statement-breakpoint
CREATE FUNCTION rbac.search_workspace(p_workspace uuid, p_member uuid, p_query text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH actor AS MATERIALIZED (
    SELECT (rbac.evaluate_permission(p_workspace, p_member, NULL, 'workspace:own')).allowed AS owner,
      lower(trim(regexp_replace(p_query, '[[:space:]]+', ' ', 'g'))) AS query
    FROM public.workspace_memberships m JOIN public.workspaces w ON w.id = m.workspace_id
    WHERE p_workspace = nullif(current_setting('app.workspace_id', true), '')::uuid
      AND m.id = p_member AND m.workspace_id = p_workspace AND m.deleted_at IS NULL AND w.deleted_at IS NULL
      AND length(p_query) <= 120 AND length(trim(regexp_replace(p_query, '[[:space:]]+', ' ', 'g'))) >= 2
  ), visible AS MATERIALIZED (
    SELECT p.id, p.name, p.description, p.updated_at, actor.query
    FROM actor CROSS JOIN rbac.allowed_projects(p_workspace, p_member, 'project:read') allowed
    JOIN public.projects p ON p.id = allowed.project_id AND p.workspace_id = p_workspace
  ), readable AS MATERIALIZED (
    SELECT * FROM visible p WHERE rbac.can_read_email(p_workspace, p_member, p.id)
  ), project_hits AS (
    SELECT jsonb_build_object('kind', 'project', 'id', p.id, 'label', left(p.name, 160)) AS result,
      (strpos(lower(p.name), p.query) > 0)::int AS priority, p.updated_at AS stamp, p.id::text AS tie
    FROM visible p
    WHERE strpos(lower(concat_ws(' ', p.name, p.description)), p.query) > 0
    ORDER BY priority DESC, stamp DESC, tie LIMIT 8
  ), email_hits AS (
    SELECT jsonb_build_object('kind', 'email', 'id', e.id, 'projectId', p.id, 'projectName', left(p.name, 160),
      'label', left(coalesce(nullif(trim(e.metadata->>'subject'), ''), 'No subject'), 200),
      'detail', left(e.metadata->'from'->>0, 120)) AS result,
      (strpos(lower(coalesce(e.metadata->>'subject', '')), p.query) > 0)::int AS priority,
      e.received_at AS stamp, e.id::text AS tie
    FROM readable p JOIN public.inbound_emails e
      ON e.workspace_id = p_workspace AND e.project_id = p.id AND e.status = 'complete'
    WHERE strpos(lower(coalesce(e.metadata->>'subject', '')), p.query) > 0
      OR EXISTS (SELECT FROM jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(e.metadata->'from') = 'array' THEN e.metadata->'from' ELSE '[]'::jsonb END
      ) sender(address) WHERE strpos(lower(sender.address), p.query) > 0)
      OR strpos(lower(regexp_replace(
        CASE WHEN coalesce(e.metadata->>'text', '') ~ '[^[:space:]]'
          THEN e.metadata->>'text'
          ELSE replace(replace(replace(replace(
            regexp_replace(regexp_replace(regexp_replace(left(coalesce(e.metadata->>'html', ''), 1000000),
              '<!--.*?-->', ' ', 'gs'),
              '<(head|script|style|template|iframe|svg)([[:space:]][^>]*)?>.*?</\1[[:space:]]*>', ' ', 'gis'),
              '<[^>]+>', ' ', 'g'),
            '&nbsp;', ' '), '&#160;', ' '), '&quot;', '"'), '&amp;', '&')
        END, '[[:space:]]+', ' ', 'g')), p.query) > 0
    ORDER BY priority DESC, stamp DESC, tie LIMIT 8
  ), attachment_hits AS (
    SELECT jsonb_build_object('kind', 'attachment', 'id', e.id::text || ':' || a.part_index, 'projectId', p.id,
      'projectName', left(p.name, 160), 'emailId', e.id, 'partIndex', a.part_index,
      'label', left(a.file_name, 200)) AS result,
      (lower(a.file_name) = p.query)::int AS priority, e.received_at AS stamp,
      e.id::text || ':' || a.part_index AS tie
    FROM readable p JOIN public.inbound_emails e
      ON e.workspace_id = p_workspace AND e.project_id = p.id AND e.status = 'complete'
    JOIN public.inbound_email_attachments a ON a.email_id = e.id
    WHERE strpos(lower(a.file_name), p.query) > 0
    ORDER BY priority DESC, stamp DESC, tie LIMIT 8
  ), role_hits AS (
    SELECT jsonb_build_object('kind', 'role', 'id', r.id, 'label', left(r.name, 160)) AS result,
      0 AS priority, NULL::timestamptz AS stamp, r.id::text AS tie
    FROM actor JOIN rbac.roles r ON actor.owner AND r.workspace_id = p_workspace AND r.archived_at IS NULL
    WHERE strpos(lower(r.name), actor.query) > 0
    ORDER BY lower(r.name), r.id LIMIT 5
  ), member_hits AS (
    SELECT jsonb_build_object('kind', 'member', 'id', m.id, 'label', left(profile.label, 160)) AS result,
      0 AS priority, NULL::timestamptz AS stamp, m.id::text AS tie
    FROM actor JOIN public.workspace_memberships m ON actor.owner AND m.workspace_id = p_workspace AND m.deleted_at IS NULL
    LEFT JOIN public.users u ON u.clerk_user_id = m.clerk_user_id AND u.deleted_at IS NULL
    CROSS JOIN LATERAL (VALUES (coalesce(nullif(trim(concat_ws(' ', u.first_name, u.last_name)), ''),
      nullif(u.username, ''), nullif(u.email, ''), m.clerk_user_id))) profile(label)
    WHERE strpos(lower(concat_ws(' ', profile.label, u.username, u.email)), actor.query) > 0
    ORDER BY lower(profile.label), m.id LIMIT 5
  )
  SELECT CASE WHEN EXISTS (SELECT FROM actor) THEN coalesce((
    SELECT jsonb_agg(result ORDER BY priority DESC, stamp DESC NULLS LAST, tie)
    FROM (SELECT * FROM project_hits UNION ALL SELECT * FROM email_hits UNION ALL SELECT * FROM attachment_hits
      UNION ALL SELECT * FROM role_hits UNION ALL SELECT * FROM member_hits) hits
  ), '[]'::jsonb) END
$$;
--> statement-breakpoint
GRANT CREATE ON SCHEMA rbac TO specai_rbac_executor;
--> statement-breakpoint
REVOKE ALL ON FUNCTION rbac.search_workspace(uuid,uuid,text) FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','specai_auth_writer','specai_ingestion_writer','specai_core_writer'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION rbac.search_workspace(uuid,uuid,text) FROM %I', role_name);
    END IF;
  END LOOP;
END
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rbac.search_workspace(uuid,uuid,text) TO specai_core_writer;
--> statement-breakpoint
ALTER FUNCTION rbac.search_workspace(uuid,uuid,text) OWNER TO specai_rbac_executor;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA rbac FROM specai_rbac_executor;
