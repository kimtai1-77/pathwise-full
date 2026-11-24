DROP POLICY IF EXISTS "Guests can receive their own external viewer broadcasts" ON realtime.messages;
CREATE POLICY "Guests can receive their own external viewer broadcasts"
ON realtime.messages
FOR SELECT TO authenticated
USING (
  extension = 'broadcast'
  AND (SELECT realtime.topic()) = 'external-viewer:' || (SELECT auth.uid())::text
);

CREATE OR REPLACE FUNCTION public.broadcast_external_viewer_link_revocation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  guest_user_id uuid;
BEGIN
  IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
    FOR guest_user_id IN
      SELECT viewer_session.viewer_user_id
      FROM public.external_viewer_sessions AS viewer_session
      WHERE viewer_session.link_id = NEW.id
        AND viewer_session.expires_at > statement_timestamp()
    LOOP
      PERFORM realtime.send(
        jsonb_build_object('link_id', NEW.id, 'revoked_at', NEW.revoked_at),
        'viewer_link_revoked',
        'external-viewer:' || guest_user_id::text,
        true
      );
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.broadcast_external_viewer_link_revocation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS broadcast_external_viewer_link_revocation ON public.external_viewer_links;
CREATE TRIGGER broadcast_external_viewer_link_revocation
AFTER UPDATE OF revoked_at ON public.external_viewer_links
FOR EACH ROW
WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
EXECUTE FUNCTION public.broadcast_external_viewer_link_revocation();