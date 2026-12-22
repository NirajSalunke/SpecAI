UPDATE rbac.permissions SET available = true WHERE key = 'project:email_intake';
--> statement-breakpoint
SET LOCAL ROLE specai_ingestion_db;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.claim_intake_email(text,text,text),
  public.complete_intake_email(text,uuid,jsonb,jsonb) FROM specai_ingestion_writer;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_intake_alias(text), public.claim_intake_email(text,text,text),
  public.complete_intake_email(text,uuid,jsonb,jsonb) TO specai_rbac_executor;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint
GRANT USAGE ON SCHEMA rbac TO specai_ingestion_writer;
--> statement-breakpoint
GRANT CREATE ON SCHEMA rbac TO specai_rbac_executor;
--> statement-breakpoint
CREATE FUNCTION rbac.lock_intake_permission(recipient text, sender_membership uuid) RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE destination record;
BEGIN
  SELECT * INTO destination FROM public.resolve_intake_alias(recipient);
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM set_config('app.workspace_id', destination.workspace_id::text, true);
  IF NOT rbac.lock_workspace(destination.workspace_id) THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.resolve_intake_alias(recipient) active
    WHERE active.alias_id = destination.alias_id) THEN RETURN false; END IF;
  RETURN (rbac.evaluate_permission(destination.workspace_id, sender_membership,
    destination.project_id, 'project:email_intake')).allowed;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.claim_intake_email(recipient text, provider_name text,
  provider_delivery_id text, sender_membership uuid)
RETURNS TABLE (email_id uuid, workspace_id uuid, project_id uuid, alias_id uuid, status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE previous_workspace text := coalesce(current_setting('app.workspace_id', true), '');
BEGIN
  IF rbac.lock_intake_permission(recipient, sender_membership) THEN
    RETURN QUERY SELECT * FROM public.claim_intake_email(recipient, provider_name, provider_delivery_id);
  END IF;
  PERFORM set_config('app.workspace_id', previous_workspace, true);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION rbac.complete_intake_email(recipient text, claimed_id uuid,
  sender_membership uuid, message jsonb, parts jsonb)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  previous_workspace text := coalesce(current_setting('app.workspace_id', true), '');
  completed boolean := false;
BEGIN
  IF rbac.lock_intake_permission(recipient, sender_membership) THEN
    completed := public.complete_intake_email(recipient, claimed_id,
      message || jsonb_build_object('senderMembershipId', sender_membership), parts);
  END IF;
  PERFORM set_config('app.workspace_id', previous_workspace, true);
  RETURN completed;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE role_name text;
BEGIN
  REVOKE ALL ON FUNCTION rbac.lock_intake_permission(text,uuid),
    rbac.claim_intake_email(text,text,text,uuid),
    rbac.complete_intake_email(text,uuid,uuid,jsonb,jsonb) FROM PUBLIC;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','specai_auth_writer',
    'specai_core_writer','specai_ingestion_writer'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION rbac.lock_intake_permission(text,uuid),
        rbac.claim_intake_email(text,text,text,uuid), rbac.complete_intake_email(text,uuid,uuid,jsonb,jsonb) FROM %I', role_name);
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rbac.claim_intake_email(text,text,text,uuid),
  rbac.complete_intake_email(text,uuid,uuid,jsonb,jsonb) TO specai_ingestion_writer;
--> statement-breakpoint
ALTER FUNCTION rbac.lock_intake_permission(text,uuid) OWNER TO specai_rbac_executor;
--> statement-breakpoint
ALTER FUNCTION rbac.claim_intake_email(text,text,text,uuid) OWNER TO specai_rbac_executor;
--> statement-breakpoint
ALTER FUNCTION rbac.complete_intake_email(text,uuid,uuid,jsonb,jsonb) OWNER TO specai_rbac_executor;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA rbac FROM specai_rbac_executor;
