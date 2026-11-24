CREATE POLICY "Only permanent users can access member data"
ON public.evidence_note_reads
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE)
WITH CHECK ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE);

CREATE POLICY "Only permanent users can access member data"
ON public.evidence_reads
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE)
WITH CHECK ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE);

CREATE POLICY "Only permanent users can access member data"
ON public.external_viewer_links
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE)
WITH CHECK ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE);

CREATE POLICY "Only permanent users can access member data"
ON public.logos
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE)
WITH CHECK ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE);

CREATE POLICY "Only permanent users can access member data"
ON public.msps
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE)
WITH CHECK ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE);

CREATE POLICY "Only permanent users can access member data"
ON public.profiles
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE)
WITH CHECK ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE);

CREATE POLICY "Only permanent users can access member data"
ON public.strategies
AS RESTRICTIVE
FOR ALL
TO authenticated
USING ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE)
WITH CHECK ((SELECT (auth.jwt() ->> 'is_anonymous')::boolean) IS FALSE);