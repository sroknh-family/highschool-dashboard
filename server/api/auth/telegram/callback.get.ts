/**
 * GET /api/auth/telegram/callback
 *
 * Step 2 of the Telegram OpenID Connect flow.
 *
 * 1. Verifies the `state` via the signed cookie OR the AES-256-GCM sealed `state`
 *    payload (handling mobile iOS/Android switches between Telegram & Safari).
 * 2. Exchanges the `code` for tokens via a server-side POST to Telegram.
 * 3. Validates the `id_token` JWT using jose + Telegram's public JWKS.
 * 4. Creates/updates `app_users` using numeric `telegram_id` (works cleanly even
 *    when the user has no `@username`, no display name, or no profile photo).
 * 5. Sets the session cookie and redirects to `/admin`, `/student`, or `/pending`.
 */
import type { OAuthState } from '../../../utils/stateCookie'
import type { TelegramClaims } from '../../../utils/telegramOidc'
import { createRemoteJWKSet } from 'jose'

/** Telegram's public JWKS endpoint – fetched and cached by jose */
const TELEGRAM_JWKS = createRemoteJWKSet(
  new URL('https://oauth.telegram.org/.well-known/jwks.json'),
)

async function redirectForExistingSession(event: Parameters<typeof getSession>[0]) {
  const existingSession = await getSession(event)
  if (!existingSession)
    return null

  const supabase = createSupabaseAdmin(event)
  const { data: user } = await supabase
    .from('app_users')
    .select('role, status')
    .eq('id', existingSession.userId)
    .maybeSingle()

  if (!user)
    return null
  if (user.status === 'rejected')
    return sendRedirect(event, '/403', 302)
  if (user.status === 'pending')
    return sendRedirect(event, '/pending', 302)
  if (user.role === 'admin')
    return sendRedirect(event, '/admin', 302)
  return sendRedirect(event, '/student', 302)
}

export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'tg-callback', 60, 10 * 60 * 1000)

  const config = useRuntimeConfig(event)
  const query = getQuery(event)
  const appUrl = normalizeAppUrl(config.appUrl)
  const redirectUri = `${appUrl}/api/auth/telegram/callback`

  const telegramClientId = String(config.telegramClientId ?? '').trim()
  const telegramClientSecret = String(config.telegramClientSecret ?? '').trim()
  const telegramBotToken = String(config.telegramBotToken ?? '').trim()
  const initialAdminTelegramId = String(config.initialAdminTelegramId ?? '').trim()
  const sessionSecret = String(config.sessionSecret ?? '').trim()

  if (!telegramClientId || !telegramClientSecret) {
    throw createError({ statusCode: 500, message: 'Telegram OIDC credentials not configured' })
  }

  // Handle user cancellation cleanly before validating state/cookies
  if (query.error) {
    clearOAuthState(event)
    return sendRedirect(event, '/login?error=cancelled', 302)
  }

  // ── 1. Resolve OAuth state (cookie first, stateless sealed state fallback) ─
  const rawState = String(query.state || '').trim()
  const cookieState = await getOAuthState(event)
  clearOAuthState(event) // consume cookie immediately (one-time use)

  let oauthState: OAuthState | null = null
  if (cookieState && rawState && rawState === cookieState.state) {
    oauthState = cookieState
  }
  else if (!cookieState && rawState && sessionSecret) {
    const unsealed = await unsealOAuthState(sessionSecret, rawState)
    if (unsealed) {
      oauthState = {
        state: rawState,
        nonce: unsealed.nonce,
        codeVerifier: unsealed.codeVerifier,
      }
    }
  }

  if (!oauthState) {
    const activeRedirect = await redirectForExistingSession(event)
    if (activeRedirect)
      return activeRedirect
    return sendRedirect(event, '/login?error=expired', 302)
  }

  const code = String(query.code || '')
  if (!code) {
    return sendRedirect(event, '/login?error=failed', 302)
  }

  // ── 2. Exchange code for tokens (server-side, never exposed to browser) ───
  const credentials = btoa(`${telegramClientId}:${telegramClientSecret}`)

  const tokenRes = await fetch('https://oauth.telegram.org/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${credentials}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: telegramClientId,
      code_verifier: oauthState.codeVerifier,
    }),
  })

  if (!tokenRes.ok) {
    const body = await tokenRes.text()
    console.error('[telegram/callback] token exchange failed:', tokenRes.status, body)
    const activeRedirect = await redirectForExistingSession(event)
    if (activeRedirect)
      return activeRedirect
    return sendRedirect(event, '/login?error=failed', 302)
  }

  const tokenData = await tokenRes.json() as { id_token?: string }
  const idToken = tokenData.id_token

  if (!idToken) {
    return sendRedirect(event, '/login?error=failed', 302)
  }

  // ── 3. Validate the id_token ──────────────────────────────────────────────
  let claims: TelegramClaims
  let telegramId: number
  try {
    const verified = await verifyTelegramIdToken(idToken, TELEGRAM_JWKS, {
      clientId: telegramClientId,
      expectedNonce: oauthState.nonce,
    })
    claims = verified.claims
    telegramId = verified.telegramId
  }
  catch (err: unknown) {
    const error = err instanceof Error ? err as Error & { code?: string } : undefined
    console.error('[telegram/callback] id_token validation failed', {
      name: error?.name ?? 'UnknownError',
      code: error?.code ?? 'UNKNOWN',
      reason: error?.message ?? String(err),
    })
    return sendRedirect(event, '/login?error=failed', 302)
  }

  // Normalize optional Telegram fields so accounts without @username/name/photo work cleanly
  const profileName = claims.name?.trim() || null
  const profileUsername = claims.preferred_username?.trim() || null
  const profilePhoto = claims.picture?.trim() || null

  // ── 4. Allowlist logic (app_users table) ──────────────────────────────────
  const supabase = createSupabaseAdmin(event)

  const { data: existingUser, error: lookupError } = await supabase
    .from('app_users')
    .select('id, role, status')
    .eq('telegram_id', telegramId)
    .maybeSingle()

  if (lookupError) {
    console.error('[telegram/callback] database lookup failed:', lookupError.message)
    throw createError({
      statusCode: 500,
      message: 'Database lookup failed. Check Supabase migration and service role key.',
    })
  }

  let userId: string
  let role: string
  let status: string
  let createdNewUser = false

  if (existingUser) {
    // Update profile + last-login (best-effort)
    await supabase.from('app_users').update({
      name: profileName,
      username: profileUsername,
      photo_url: profilePhoto,
      last_login_at: new Date().toISOString(),
    }).eq('id', existingUser.id)

    userId = existingUser.id
    role = existingUser.role
    status = existingUser.status
  }
  else {
    // New user: check bootstrap condition for first admin
    const isBootstrapCandidate
      = !!initialAdminTelegramId
        && String(telegramId) === initialAdminTelegramId

    let isFirstAdmin = false
    if (isBootstrapCandidate) {
      const { count } = await supabase
        .from('app_users')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin')
        .eq('status', 'approved')
      isFirstAdmin = (count ?? 0) === 0
    }

    const newRole = isFirstAdmin ? 'admin' : 'student'
    const newStatus = isFirstAdmin ? 'approved' : 'pending'

    const { data: newUser, error: insertError } = await supabase
      .from('app_users')
      .insert({
        telegram_id: telegramId,
        name: profileName,
        username: profileUsername,
        photo_url: profilePhoto,
        role: newRole,
        status: newStatus,
        last_login_at: new Date().toISOString(),
      })
      .select('id, role, status')
      .single()

    if (insertError || !newUser) {
      console.error('[telegram/callback] failed to create user:', insertError?.message)
      throw createError({ statusCode: 500, message: 'Could not create user account' })
    }

    userId = newUser.id
    role = newUser.role
    status = newUser.status
    createdNewUser = true

    // Best-effort: notify admins with Approve / Reject inline buttons
    if (status === 'pending') {
      runInBackground(event, notifyAdminsPending(telegramBotToken, supabase, {
        userId,
        name: profileName ?? undefined,
        username: profileUsername ?? undefined,
        telegramId,
      }))
    }
  }

  // ── 5. Handle rejected accounts ───────────────────────────────────────────
  if (createdNewUser)
    publishRealtimeTopics(event, ['approvals'])
  if (status === 'rejected') {
    clearSession(event)
    return sendRedirect(event, '/403', 302)
  }

  // ── 6. Set session cookie ─────────────────────────────────────────────────
  await setSession(event, { userId, role, status, tgId: telegramId })

  // ── 7. Redirect to the right area ────────────────────────────────────────
  if (status === 'pending')
    return sendRedirect(event, '/pending', 302)
  if (role === 'admin')
    return sendRedirect(event, '/admin', 302)
  return sendRedirect(event, '/student', 302)
})

/**
 * Best-effort Telegram bot notification to all approved admins with inline
 * Approve Student / Approve Admin / Reject buttons.
 */
async function notifyAdminsPending(
  botToken: string | undefined,
  supabase: ReturnType<typeof createSupabaseAdmin>,
  user: { userId: string, name?: string, username?: string, telegramId: number },
) {
  if (!botToken)
    return

  const { data: admins } = await supabase
    .from('app_users')
    .select('telegram_id')
    .eq('role', 'admin')
    .eq('status', 'approved')

  if (!admins?.length)
    return

  const name = user.name || (user.username ? `@${user.username}` : `Telegram #${user.telegramId}`)
  const text
    = `🔔 New login request\n\n`
      + `Name: ${name}\n`
      + `Username: ${user.username ? `@${user.username}` : 'No @username'}\n`
      + `Telegram ID: ${user.telegramId}\n\n`
      + `Choose an action below or open /admin/approvals.`

  await Promise.allSettled(
    admins.map(admin =>
      fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: admin.telegram_id,
          text,
          reply_markup: buildPendingApprovalKeyboard(user.userId),
        }),
      }),
    ),
  )
}
