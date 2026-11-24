CREATE POLICY "No client access to external viewer sessions"
ON public.external_viewer_sessions
AS RESTRICTIVE
FOR ALL
TO anon, authenticated
USING (false)
WITH CHECK (false);