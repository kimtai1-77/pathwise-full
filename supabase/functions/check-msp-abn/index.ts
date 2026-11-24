import { withSupabase } from 'npm:@supabase/server@^1'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: corsHeaders })
}

function isValidAbn(abn: string) {
  if (!/^\d{11}$/.test(abn)) return false

  const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19]
  const checksum = [...abn].reduce((total, digit, index) => {
    const value = Number(digit) - (index === 0 ? 1 : 0)
    return total + value * weights[index]
  }, 0)

  return checksum % 89 === 0
}

const handler = withSupabase({ auth: 'publishable' }, async (req, ctx) => {
  if (req.method !== 'POST') return jsonError('Only POST requests are supported.', 405)

  let body: { abn?: unknown }
  try {
    body = await req.json()
  } catch {
    return jsonError('Request body must be valid JSON.', 400)
  }

  const abn = typeof body.abn === 'string' ? body.abn.replace(/[\s-]/g, '') : ''
  if (!isValidAbn(abn)) return jsonError('Please enter a valid 11-digit ABN.', 400)

  const { data, error } = await ctx.supabaseAdmin
    .from('msps')
    .select('id')
    .eq('abn', abn)
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('Could not check for an existing MSP ABN', error)
    return jsonError('Could not check whether this ABN is already registered. Please try again.', 500)
  }

  return Response.json({ exists: Boolean(data) }, { headers: corsHeaders })
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const response = await handler(req)
    const headers = new Headers(response.headers)
    for (const [name, value] of Object.entries(corsHeaders)) headers.set(name, value)
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  } catch (error) {
    console.error('Unexpected ABN availability check error', error)
    return jsonError('Could not check whether this ABN is already registered. Please try again.', 500)
  }
})
