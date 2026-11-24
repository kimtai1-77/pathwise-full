import { withSupabase } from 'npm:@supabase/server@^1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function errorResponse(error: string, status: number, code?: string) {
  return Response.json({ error, ...(code && { code }) }, { status })
}

const authenticatedHandler = withSupabase({ auth: 'user' }, async (req, ctx) => {
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405)

  let body: { link_id?: unknown; viewer_user_id?: unknown; is_preview?: unknown }
  try {
    body = await req.json()
  } catch {
    return errorResponse('Request body must be valid JSON', 400)
  }

  const linkId = typeof body.link_id === 'string' ? body.link_id : ''
  const viewerUserId = typeof body.viewer_user_id === 'string' ? body.viewer_user_id : ''
  if (!linkId || !viewerUserId) return errorResponse('Link and viewer session are required', 400)

  const callerId = ctx.userClaims?.id
  const callerEmail = typeof ctx.userClaims?.email === 'string'
    ? ctx.userClaims.email.trim().toLowerCase()
    : ''
  if (typeof callerId !== 'string' || !callerEmail) return errorResponse('Sign in with the recipient email first', 401)

  if (
    ctx.userClaims
    && 'is_anonymous' in ctx.userClaims
    && ctx.userClaims.is_anonymous === true
  ) {
    return errorResponse('A verified email session is required to open this viewer link', 403)
  }

  const { data: link, error: linkError } = await ctx.supabaseAdmin
    .from('external_viewer_links')
    .select('id, tenant_id, msp_id, recipient_email, created_by, is_preview, expires_at, revoked_at')
    .eq('id', linkId)
    .maybeSingle()

  if (linkError) {
    console.error('Could not load external viewer link', linkError)
    return errorResponse('Could not verify this viewer link', 500)
  }
  if (!link) return errorResponse('This viewer link is unavailable', 404)

  if (link.is_preview) {
    if (link.created_by !== callerId || link.recipient_email.toLowerCase() !== callerEmail) {
      return errorResponse('This preview does not belong to your account', 403)
    }
  } else if (body.is_preview === true) {
    const { data: profile, error: profileError } = await ctx.supabaseAdmin
      .from('profiles')
      .select('msp_id, role, deactivated_at')
      .eq('id', callerId)
      .maybeSingle()

    if (profileError) return errorResponse('Could not verify preview access', 500)
    if (!profile || profile.deactivated_at || profile.msp_id !== link.msp_id || !['owner', 'msp_admin', 'technician'].includes(profile.role)) {
      return errorResponse('You are not allowed to preview this link', 403)
    }
  } else if (link.recipient_email.toLowerCase() !== callerEmail) {
    return errorResponse('This viewer link was sent to a different email address', 403)
  }

  if (link.revoked_at) {
    return errorResponse('This external viewer link has been revoked.', 410, 'link_revoked')
  }
  if (new Date(link.expires_at).getTime() <= Date.now()) {
    return errorResponse('This external viewer link has expired.', 410, 'link_expired')
  }

  const { data: viewerAuth, error: viewerAuthError } = await ctx.supabaseAdmin.auth.admin.getUserById(viewerUserId)
  if (viewerAuthError || !viewerAuth.user) return errorResponse('Could not verify the viewer session', 400)
  if (viewerAuth.user.is_anonymous !== true) {
    return errorResponse('The viewer session must be an isolated anonymous session', 403)
  }

  const { error: sessionError } = await ctx.supabaseAdmin
    .from('external_viewer_sessions')
    .upsert({
      viewer_user_id: viewerUserId,
      link_id: link.id,
      expires_at: link.expires_at,
    }, { onConflict: 'viewer_user_id' })

  if (sessionError) {
    console.error('Could not bind the viewer session to its link', sessionError)
    return errorResponse('Could not activate this viewer session', 500)
  }

  return Response.json({
    ok: true,
    tenant_id: link.tenant_id,
    recipient_email: link.recipient_email,
    expires_at: link.expires_at,
    server_time: new Date().toISOString(),
  })
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const response = await authenticatedHandler(req)
    const headers = new Headers(response.headers)
    for (const [header, value] of Object.entries(corsHeaders)) headers.set(header, value)
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  } catch (error) {
    console.error('Unexpected external viewer session error', error)
    return new Response(JSON.stringify({ error: 'Unexpected external viewer error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})