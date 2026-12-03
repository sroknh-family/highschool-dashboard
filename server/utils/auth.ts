/**
 * server/utils/auth.ts
 *
 * Session helpers and the `requireUser` guard used by every API route.
 *
 * Sessions are stored as a signed HS256 JWT in an httpOnly, Secure,
 * SameSite=Lax cookie called `session`.  The JWT payload contains only the
 * minimum needed: { userId, role, status }.  The real role/status is
 * re-fetched from the database on every protected request so that revoking
 * access takes effect immediately.
 */
import type { H3Event } from 'h3'
import type { JWTPayload } from 'jose'
import type { SessionPayload } from './authGuard'
import { createError, deleteCookie, getCookie, getHeader, getRequestProtocol, setCookie } from 'h3'
import { SignJWT } from 'jose'
import { assertUserAccess, AuthGuardError, canBypassOriginForBearer, extractBearerToken, isAllowedOrigin, normalizeAppUrl, verifySessionToken } from './authGuard'
import { createSupabaseAdmin } from './supabase'

const COOKIE_NAME = 'session'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 7 // 7 days in seconds

/** Determine whether cookies should carry the Secure flag (HTTPS in production). */
export function isSecureCookie(event: H3Event): boolean {
  const config = useRuntimeConfig(event)
  return normalizeAppUrl(config.appUrl).startsWith('https://') || getRequestProtocol(event) === 'https'
}

/** Coerce and validate the HS256 session secret from runtimeConfig. */
export function getSessionSecretBytes(event: H3Event): Uint8Array {
  const config = useRuntimeConfig(event)
  const secret = String(config.sessionSecret ?? '').trim()
  if (!secret) {
    throw createError({ statusCode: 500, message: 'SESSION_SECRET not configured' })
  }
  return new TextEncoder().encode(secret)
}

/** Sign a session JWT token with configurable expiry (default 7d). */
export async function signSessionToken(
  event: H3Event,
  payload: Omit<SessionPayload, keyof JWTPayload>,
  expiresIn = '7d',
): Promise<string> {
  const secret = getSessionSecretBytes(event)
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secret)
}

/** Sign a new session JWT and set the httpOnly cookie. */
export async function setSession(event: H3Event, payload: Omit<SessionPayload, keyof JWTPayload>) {
  const token = await signSessionToken(event, payload, '7d')

  // httpOnly so JS cannot read it, Secure over HTTPS, SameSite=Lax to allow
  // the redirect from Telegram back to our callback URL
  setCookie(event, COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureCookie(event),
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE,
    path: '/',
  })
}

/** Verify the Bearer token or session cookie and return the payload, or null. */
export async function getSession(event: H3Event): Promise<SessionPayload | null> {
  const bearer = extractBearerToken(getHeader(event, 'authorization'))
  const token = bearer || getCookie(event, COOKIE_NAME)
  if (!token)
    return null

  const secret = getSessionSecretBytes(event)
  return verifySessionToken(token, secret)
}

/** Clear the session cookie (logout). */
export function clearSession(event: H3Event) {
  deleteCookie(event, COOKIE_NAME, {
    httpOnly: true,
    secure: isSecureCookie(event),
    sameSite: 'lax',
    path: '/',
  })
}

/**
 * requireUser – call this at the top of every protected API route.
 *
 * 1. Reads and verifies the session JWT from the cookie.
 * 2. Re-checks the user's CURRENT role + status in the database (so banning
 *    takes effect immediately without waiting for the JWT to expire).
 * 3. Throws 401 if no valid session, 403 if role/status not allowed.
 */
export async function requireUser(
  event: H3Event,
  opts: { roles?: string[] } = {},
) {
  const session = await getSession(event)
  if (!session) {
    throw createError({ statusCode: 401, message: 'Not authenticated' })
  }

  // Re-verify status/role from DB on every request (security: immediate effect)
  const supabase = createSupabaseAdmin(event)
  const { data: user, error } = await supabase
    .from('app_users')
    .select('id, role, status')
    .eq('id', session.userId)
    .maybeSingle()

  if (error) {
    throw createError({ statusCode: 500, message: 'Failed to verify user session' })
  }

  try {
    const checked = assertUserAccess(user, opts.roles)
    return { ...session, role: checked.role, status: checked.status }
  }
  catch (err) {
    if (err instanceof AuthGuardError) {
      throw createError({ statusCode: err.statusCode, message: err.message })
    }
    throw err
  }
}

/** Strict Origin/Referer check for state-mutating requests (POST/PUT/PATCH/DELETE). */
export function checkOrigin(event: H3Event) {
  if (canBypassOriginForBearer(
    getHeader(event, 'authorization'),
    getHeader(event, 'origin'),
    Boolean(getCookie(event, COOKIE_NAME)),
  )) {
    return
  }

  const config = useRuntimeConfig(event)
  const allowed = isAllowedOrigin(
    event.method,
    getHeader(event, 'origin'),
    getHeader(event, 'referer'),
    config.appUrl,
    getHeader(event, 'host') || '',
  )

  if (!allowed) {
    throw createError({ statusCode: 403, message: 'Invalid origin' })
  }
}
