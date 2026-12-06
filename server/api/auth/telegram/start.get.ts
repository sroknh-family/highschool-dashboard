/**
 * GET /api/auth/telegram/start
 *
 * Step 1 of the Telegram OpenID Connect Authorization Code + PKCE flow.
 *
 * 1. Generates a random `nonce` and PKCE `code_verifier`.
 * 2. Seals them in both a short-lived signed cookie AND an AES-256-GCM encrypted
 *    URL-safe `state` parameter so iOS/Android browser switches (e.g. Telegram app
 *    opening the callback in Safari) succeed reliably without losing state.
 * 3. Redirects the browser to Telegram's authorization endpoint.
 */
export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'tg-start', 60, 10 * 60 * 1000)

  const config = useRuntimeConfig(event)
  // Nitro parses env vars through destr(), which turns numeric IDs into numbers;
  // coerce back to string before passing to URLSearchParams.
  const telegramClientId = String(config.telegramClientId ?? '').trim()
  const sessionSecret = String(config.sessionSecret ?? '').trim()

  if (!telegramClientId) {
    throw createError({ statusCode: 500, message: 'TELEGRAM_CLIENT_ID not configured' })
  }
  if (!sessionSecret) {
    throw createError({ statusCode: 500, message: 'SESSION_SECRET not configured' })
  }

  const appUrl = normalizeAppUrl(config.appUrl)
  const redirectUri = `${appUrl}/api/auth/telegram/callback`

  // Generate PKCE pair and nonce using Web Crypto (Cloudflare Workers compatible)
  const codeVerifier = generateCodeVerifier()
  const codeChallenge = await generateCodeChallenge(codeVerifier)
  const nonce = generateRandom(12)

  // Encrypt { nonce, codeVerifier, exp } directly into `state` so mobile
  // browser context switches never break the callback.
  const state = await sealOAuthState(sessionSecret, { nonce, codeVerifier }, 600)

  // Also persist in short-lived httpOnly cookie for same-browser binding
  await setOAuthState(event, { state, nonce, codeVerifier })

  // Build the authorization URL per Telegram's OIDC docs
  const params = new URLSearchParams({
    client_id: telegramClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid profile',
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  })

  const authUrl = `https://oauth.telegram.org/auth?${params.toString()}`

  return sendRedirect(event, authUrl, 302)
})
