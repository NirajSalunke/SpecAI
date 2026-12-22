INSERT INTO rbac.permissions (key, label, scope_type, group_key, available)
VALUES ('project:email_read', 'Read emails and attachments', 'project', 'email', true);
--> statement-breakpoint
GRANT SELECT (id, workspace_id, project_id, status, metadata, received_at)
  ON public.inbound_emails TO specai_rbac_executor;
--> statement-breakpoint
GRANT SELECT (email_id, part_index, object_path, file_name, content_type, byte_size)
  ON public.inbound_email_attachments TO specai_rbac_executor;
--> statement-breakpoint
CREATE POLICY rbac_email_read ON public.inbound_emails FOR SELECT TO specai_rbac_executor
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid AND status = 'complete');
--> statement-breakpoint
CREATE POLICY rbac_email_attachment_read ON public.inbound_email_attachments FOR SELECT TO specai_rbac_executor
  USING (EXISTS (SELECT FROM public.inbound_emails e WHERE e.id = email_id));
--> statement-breakpoint
CREATE FUNCTION rbac.can_read_email(p_workspace uuid, p_member uuid, p_project uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(p_workspace = nullif(current_setting('app.workspace_id', true), '')::uuid
    AND (rbac.evaluate_permission(p_workspace, p_member, p_project, 'project:read')).allowed
    AND (rbac.evaluate_permission(p_workspace, p_member, p_project, 'project:email_read')).allowed, false)
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.list_project_emails(p_workspace uuid, p_member uuid, p_project uuid,
  p_search text, p_before timestamptz, p_before_id uuid, p_limit integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN rbac.can_read_email(p_workspace, p_member, p_project) THEN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', page.id, 'receivedAt', page.received_at, 'subject', page.metadata->>'subject',
      'from', page.metadata->'from', 'attachmentCount',
      (SELECT count(*) FROM public.inbound_email_attachments a WHERE a.email_id = page.id)
    ) ORDER BY page.received_at DESC, page.id DESC)
    FROM (
      SELECT e.id, e.received_at, e.metadata
      FROM public.inbound_emails e
      WHERE e.workspace_id = p_workspace AND e.project_id = p_project AND e.status = 'complete'
        AND (p_before IS NULL OR (e.received_at, e.id) < (p_before, p_before_id))
        AND (coalesce(p_search, '') = '' OR
          strpos(lower(coalesce(e.metadata->>'subject', '')), lower(p_search)) > 0 OR EXISTS (
            SELECT FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.metadata->'from') = 'array'
              THEN e.metadata->'from' ELSE '[]'::jsonb END) AS sender(address)
            WHERE strpos(lower(sender.address), lower(p_search)) > 0
          ))
      ORDER BY e.received_at DESC, e.id DESC
      LIMIT least(greatest(p_limit, 1), 51)
    ) page
  ), '[]'::jsonb) END
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.get_project_email(p_workspace uuid, p_member uuid, p_project uuid, p_email uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', e.id, 'receivedAt', e.received_at, 'subject', e.metadata->>'subject',
    'from', e.metadata->'from', 'to', e.metadata->'to', 'cc', e.metadata->'cc',
    'text', e.metadata->>'text', 'hasHtmlBody', coalesce(length(e.metadata->>'html') > 0, false),
    'htmlFallback', CASE WHEN coalesce(e.metadata->>'text', '') !~ '[^[:space:]]'
      THEN left(e.metadata->>'html', 1000000) END,
    'attachments', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.part_index, 'fileName', a.file_name, 'contentType', a.content_type, 'byteSize', a.byte_size
      ) ORDER BY a.part_index)
      FROM public.inbound_email_attachments a WHERE a.email_id = e.id
    ), '[]'::jsonb)
  )
  FROM public.inbound_emails e
  WHERE e.workspace_id = p_workspace AND e.project_id = p_project AND e.id = p_email
    AND e.status = 'complete' AND rbac.can_read_email(p_workspace, p_member, p_project)
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.get_project_email_attachment(
  p_workspace uuid, p_member uuid, p_project uuid, p_email uuid, p_part integer)
RETURNS TABLE (object_path text, file_name text, byte_size bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.object_path, a.file_name, a.byte_size
  FROM public.inbound_emails e JOIN public.inbound_email_attachments a ON e.id = a.email_id
  WHERE e.workspace_id = p_workspace AND e.project_id = p_project AND e.id = p_email
    AND a.part_index = p_part AND e.status = 'complete'
    AND rbac.can_read_email(p_workspace, p_member, p_project)
$$;
--> statement-breakpoint
GRANT CREATE ON SCHEMA rbac TO specai_rbac_executor;
--> statement-breakpoint
DO $$
DECLARE
  routine text;
  role_name text;
BEGIN
  FOREACH routine IN ARRAY ARRAY['can_read_email(uuid,uuid,uuid)',
    'list_project_emails(uuid,uuid,uuid,text,timestamptz,uuid,integer)',
    'get_project_email(uuid,uuid,uuid,uuid)', 'get_project_email_attachment(uuid,uuid,uuid,uuid,integer)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION rbac.%s FROM PUBLIC', routine);
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','specai_auth_writer',
      'specai_core_writer','specai_ingestion_writer'] LOOP
      IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION rbac.%s FROM %I', routine, role_name);
      END IF;
    END LOOP;
    IF routine NOT LIKE 'can_read_email(%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION rbac.%s TO specai_core_writer', routine);
    END IF;
    EXECUTE format('ALTER FUNCTION rbac.%s OWNER TO specai_rbac_executor', routine);
  END LOOP;
END;
$$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA rbac FROM specai_rbac_executor;
