const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8'
}

const actions = new Set([
  'profile', 'dashboard', 'list', 'detail', 'stations', 'create',
  'messages', 'read_message', 'saved_items', 'save_item', 'delete_item', 'statements', 'statements_page', 'statement_detail'
])
// Forward only the public shipper contract. PostgreSQL authorization failures
// do not identify an unbound shipper.
const shipperCodes = new Set([
  'SHIPPER_NOT_BOUND', 'SHIPPER_READ_ONLY', 'SHIPPER_ORDER_NOT_FOUND',
  'SHIPPER_RECORD_NOT_FOUND', 'SHIPPER_ORDER_INPUT', 'SHIPPER_REQUEST_USED', 'SHIPPER_NUMBER_RULE'
])

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply({ code: 'METHOD_NOT_ALLOWED' }, 405)
  const bearer = request.headers.get('Authorization')
  if (!bearer || !/^Bearer [^\s]+$/.test(bearer)) return reply({ code: 'UNAUTHORIZED' }, 401)

  const url = Deno.env.get('SUPABASE_URL')
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !publicKey || !serviceKey) return reply({ code: 'SHIPPER_UNAVAILABLE' }, 503)

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return reply({ code: 'SHIPPER_ORDER_INPUT' }, 400)
  }
  if (!input || typeof input !== 'object' || !('action' in input) ||
      typeof input.action !== 'string' || !actions.has(input.action)) {
    return reply({ code: 'SHIPPER_ORDER_INPUT' }, 400)
  }
  const params = 'params' in input ? input.params : {}
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return reply({ code: 'SHIPPER_ORDER_INPUT' }, 400)
  }

  try {
    const auth = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: publicKey, Authorization: bearer }
    })
    if (auth.status === 401 || auth.status === 403) return reply({ code: 'UNAUTHORIZED' }, 401)
    if (!auth.ok) return reply({ code: 'SHIPPER_UNAVAILABLE' }, 503)
    const identity: unknown = await auth.json()
    if (!identity || typeof identity !== 'object' || !('id' in identity) ||
        typeof identity.id !== 'string' || !/^[a-f\d-]{36}$/i.test(identity.id) ||
        ('is_anonymous' in identity && identity.is_anonymous === true)) {
      return reply({ code: 'UNAUTHORIZED' }, 401)
    }

    // Auth validates the token before its session claim is used. Mobile access also
    // checks the live session so a password reset takes effect before JWT expiry.
    const encoded = bearer.slice(7).split('.')[1]
    let sessionId: unknown
    try {
      const claims: unknown = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=')))
      if (claims && typeof claims === 'object' && 'sub' in claims && claims.sub === identity.id && 'session_id' in claims) sessionId = claims.session_id
    } catch { return reply({ code: 'UNAUTHORIZED' }, 401) }
    if (typeof sessionId !== 'string' || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(sessionId)) {
      return reply({ code: 'UNAUTHORIZED' }, 401)
    }
    const activeSession = await fetch(`${url}/rest/v1/rpc/mobile_account_session_active`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_auth_user_id: identity.id, p_session_id: sessionId })
    })
    if (!activeSession.ok) return reply({ code: 'SHIPPER_UNAVAILABLE' }, 503)
    if (await activeSession.json() !== true) return reply({ code: 'UNAUTHORIZED' }, 401)

    const result = await fetch(`${url}/rest/v1/rpc/tms_shipper_mobile`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_auth_user_id: identity.id, p_action: input.action, p_params: params })
    })
    const data = await result.json()
    if (result.ok) return reply(data)
    const code = data?.code
    if (shipperCodes.has(code)) return reply({ code }, result.status)
    if (code === '42501') return reply({ code: 'PERMISSION_DENIED' }, 403)
    if (code === '22P02' || code === '22007' || code === '22023') return reply({ code: 'SHIPPER_ORDER_INPUT' }, 400)
    console.error('tms_shipper_mobile', input.action, result.status, data?.code)
  } catch (error) {
    console.error('tms_shipper_mobile connection failed', error instanceof Error ? error.name : 'unknown')
  }
  return reply({ code: 'SHIPPER_UNAVAILABLE' }, 503)
})
