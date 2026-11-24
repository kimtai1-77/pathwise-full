ALTER TABLE public.external_viewer_links
	ADD COLUMN renewed_at timestamptz;

ALTER TABLE public.external_viewer_links
	DROP CONSTRAINT external_viewer_links_expiry_range,
	ADD CONSTRAINT external_viewer_links_expiry_range CHECK (
		(renewed_at IS NULL OR renewed_at >= created_at)
		AND expires_at > COALESCE(renewed_at, created_at)
		AND expires_at <= COALESCE(renewed_at, created_at) + interval '31 days'
	);

ALTER POLICY "MSP members can create external viewer links"
ON public.external_viewer_links
WITH CHECK (
	renewed_at IS NULL
	AND created_by = (SELECT auth.uid())
	AND public.can_manage_external_links(msp_id)
	AND EXISTS (
		SELECT 1 FROM public.tenants AS tenant
		WHERE tenant.id = external_viewer_links.tenant_id
			AND tenant.msp_id = external_viewer_links.msp_id
	)
);

CREATE FUNCTION private.sync_external_viewer_session_expiry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
	SELECT link.expires_at INTO NEW.expires_at
	FROM public.external_viewer_links AS link
	WHERE link.id = NEW.link_id
		AND link.revoked_at IS NULL
		AND link.expires_at > statement_timestamp()
	FOR SHARE;

	IF NOT FOUND THEN
		RAISE EXCEPTION 'Viewer link is unavailable' USING ERRCODE = '42501';
	END IF;
	RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.sync_external_viewer_session_expiry() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER sync_external_viewer_session_expiry
BEFORE INSERT OR UPDATE OF link_id, expires_at ON public.external_viewer_sessions
FOR EACH ROW EXECUTE FUNCTION private.sync_external_viewer_session_expiry();

CREATE FUNCTION private.renew_external_viewer_link(target_link_id uuid, duration_days integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
	target_link public.external_viewer_links%ROWTYPE;
	renewal_time timestamptz := statement_timestamp();
	new_expiry timestamptz;
	viewer_user_id uuid;
BEGIN
	IF (SELECT auth.uid()) IS NULL OR COALESCE((SELECT (auth.jwt() ->> 'is_anonymous')::boolean), true) THEN
		RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
	END IF;
	IF duration_days IS NULL OR duration_days NOT IN (1, 7, 30) THEN
		RAISE EXCEPTION 'Invalid renewal period' USING ERRCODE = '22023';
	END IF;

	SELECT * INTO target_link
	FROM public.external_viewer_links AS link
	WHERE link.id = target_link_id
	FOR UPDATE;

	IF NOT FOUND OR NOT EXISTS (
		SELECT 1 FROM public.profiles AS profile
		WHERE profile.id = (SELECT auth.uid())
			AND profile.msp_id = target_link.msp_id
			AND profile.role IN ('owner', 'msp_admin', 'technician')
			AND profile.deactivated_at IS NULL
	) THEN
		RAISE EXCEPTION 'Not authorized to renew this link' USING ERRCODE = '42501';
	END IF;
	IF target_link.is_preview OR target_link.revoked_at IS NOT NULL OR target_link.expires_at <= renewal_time THEN
		RAISE EXCEPTION 'Only active viewer links can be renewed' USING ERRCODE = '22023';
	END IF;

	new_expiry := renewal_time + make_interval(days => duration_days);
	UPDATE public.external_viewer_links
	SET renewed_at = renewal_time, expires_at = new_expiry
	WHERE id = target_link_id;

	FOR viewer_user_id IN
		UPDATE public.external_viewer_sessions
		SET expires_at = new_expiry
		WHERE link_id = target_link_id AND expires_at > renewal_time
		RETURNING external_viewer_sessions.viewer_user_id
	LOOP
		PERFORM realtime.send(
			jsonb_build_object('link_id', target_link_id, 'expires_at', new_expiry, 'server_time', renewal_time),
			'viewer_link_renewed',
			'external-viewer:' || viewer_user_id::text,
			true
		);
	END LOOP;

	RETURN jsonb_build_object('expires_at', new_expiry, 'server_time', renewal_time);
END;
$$;

REVOKE ALL ON FUNCTION private.renew_external_viewer_link(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.renew_external_viewer_link(uuid, integer) TO authenticated;

CREATE FUNCTION public.renew_external_viewer_link(target_link_id uuid, duration_days integer)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
	SELECT private.renew_external_viewer_link(target_link_id, duration_days);
$$;

REVOKE ALL ON FUNCTION public.renew_external_viewer_link(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renew_external_viewer_link(uuid, integer) TO authenticated;
