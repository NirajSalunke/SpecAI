BEGIN;

INSERT INTO storage.buckets (id, name, public)
VALUES ('inbound-email', 'inbound-email', false)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'inbound-email' AND name = 'inbound-email' AND public IS FALSE
  ) THEN
    RAISE EXCEPTION 'Expected the inbound-email bucket to be private';
  END IF;
END;
$$;

-- Prevent broad Storage policies for other buckets from applying to email.
DROP POLICY IF EXISTS inbound_email_no_browser_access ON storage.objects;
CREATE POLICY inbound_email_no_browser_access ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'inbound-email')
  WITH CHECK (bucket_id <> 'inbound-email');

COMMIT;
