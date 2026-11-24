ALTER FUNCTION public.deactivate_msp_member(uuid) SET SCHEMA private;
ALTER FUNCTION private.deactivate_msp_member(uuid) SECURITY DEFINER;
ALTER FUNCTION private.deactivate_msp_member(uuid) SET search_path = '';

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
REVOKE ALL ON FUNCTION private.deactivate_msp_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.deactivate_msp_member(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.deactivate_msp_member(target_profile_id uuid)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.deactivate_msp_member(target_profile_id);
$$;

REVOKE ALL ON FUNCTION public.deactivate_msp_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deactivate_msp_member(uuid) TO authenticated, service_role;