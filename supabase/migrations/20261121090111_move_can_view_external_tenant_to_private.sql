CREATE SCHEMA private AUTHORIZATION postgres;

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

ALTER FUNCTION public.can_view_external_tenant(uuid) SET SCHEMA private;
ALTER FUNCTION private.can_view_external_tenant(uuid) SECURITY DEFINER;
ALTER FUNCTION private.can_view_external_tenant(uuid) SET search_path = '';

REVOKE ALL ON FUNCTION private.can_view_external_tenant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_view_external_tenant(uuid) TO authenticated, service_role;