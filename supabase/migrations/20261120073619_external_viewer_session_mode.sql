ALTER TABLE public.external_viewer_links
  ADD COLUMN IF NOT EXISTS is_preview boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.external_viewer_sessions (
  viewer_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  link_id uuid NOT NULL REFERENCES public.external_viewer_links(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS external_viewer_sessions_link_idx
  ON public.external_viewer_sessions (link_id, expires_at);

ALTER TABLE public.external_viewer_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.external_viewer_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.external_viewer_sessions TO service_role;

CREATE OR REPLACE FUNCTION public.can_view_external_tenant(target_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.external_viewer_sessions AS viewer_session
    JOIN public.external_viewer_links AS link ON link.id = viewer_session.link_id
    WHERE viewer_session.viewer_user_id = (SELECT auth.uid())
      AND viewer_session.expires_at > statement_timestamp()
      AND link.tenant_id = target_tenant_id
      AND link.revoked_at IS NULL
      AND link.expires_at > statement_timestamp()
  );
$$;

REVOKE ALL ON FUNCTION public.can_view_external_tenant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_external_tenant(uuid) TO authenticated;

DROP POLICY IF EXISTS "Recipients can read their active external viewer links" ON public.external_viewer_links;
CREATE POLICY "Recipients can read their active external viewer links"
ON public.external_viewer_links
FOR SELECT TO authenticated
USING (
  is_preview = false
  AND lower(recipient_email) = lower(btrim((SELECT auth.jwt() ->> 'email')))
  AND revoked_at IS NULL
  AND expires_at > statement_timestamp()
);

CREATE OR REPLACE FUNCTION public.handle_new_msp_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  business_name text;
  abn_number text;
  new_msp_id uuid;
  matching_invitation_count integer;
  invitation_msp_id uuid;
  invitation_role text;
  external_viewer_msp_id uuid;
BEGIN
  IF COALESCE(new.is_anonymous, false) THEN
    RETURN new;
  END IF;

  IF new.email IS NULL OR btrim(new.email) = '' THEN
    RAISE EXCEPTION 'An email address is required.' USING errcode = '23514';
  END IF;

  SELECT count(*), (array_agg(i.msp_id))[1], (array_agg(i.role))[1]
  INTO matching_invitation_count, invitation_msp_id, invitation_role
  FROM public.msp_invitations AS i
  WHERE i.status = 'pending'
    AND lower(btrim(i.email)) = lower(btrim(new.email));

  IF matching_invitation_count > 1 THEN
    RAISE EXCEPTION 'Multiple pending invitations exist for this email. Resolve the duplicates before creating the account.'
      USING errcode = '23514';
  ELSIF matching_invitation_count = 1 THEN
    INSERT INTO public.profiles (id, msp_id, full_name, email, role)
    VALUES (
      new.id,
      invitation_msp_id,
      nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
      new.email,
      invitation_role
    );
    RETURN new;
  END IF;

  SELECT link.msp_id
  INTO external_viewer_msp_id
  FROM public.external_viewer_links AS link
  WHERE lower(link.recipient_email) = lower(btrim(new.email))
    AND link.revoked_at IS NULL
    AND link.is_preview = false
    AND link.expires_at > now()
  ORDER BY link.created_at DESC
  LIMIT 1;

  IF external_viewer_msp_id IS NOT NULL THEN
    INSERT INTO public.profiles (id, msp_id, full_name, email, role)
    VALUES (
      new.id,
      external_viewer_msp_id,
      nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
      new.email,
      'external_viewer'
    );
    RETURN new;
  END IF;

  business_name := btrim(coalesce(new.raw_user_meta_data ->> 'msp_name', ''));
  abn_number := nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'abn', ''), '[^0-9]', '', 'g'), '');

  IF business_name = '' THEN
    RAISE EXCEPTION 'A business name is required.' USING errcode = '23514';
  END IF;

  INSERT INTO public.msps (msp_name, display_name, abn)
  VALUES (business_name, business_name, abn_number)
  RETURNING id INTO new_msp_id;

  INSERT INTO public.profiles (id, msp_id, full_name, email, role)
  VALUES (
    new.id,
    new_msp_id,
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    new.email,
    'owner'
  );

  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_msp_signup() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_existing_controls_to_new_tenant() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_new_control_to_all_tenants() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clear_profile_inviter_references_before_delete() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_auth_user_after_profile_delete() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_matching_msp_invitation_after_profile_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_msp_name_to_profiles() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_profile_full_name_from_auth_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_profile_msp_name_from_msp() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_tenant_control_control_name() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_tenant_control_tenant_name() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_tenant_msp_name() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_tenants_msp_name_from_msp() FROM PUBLIC, anon, authenticated;