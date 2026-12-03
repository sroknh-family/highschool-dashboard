/**
 * server/utils/authGuard.ts
 *
 * Pure, framework-free session verification, role guard, and Origin check
 * helpers (imported by server/utils/auth.ts and unit-tested directly).
 */
import type { JWTPayload } from 'jose'
import { jwtVerify } from 'jose'

export interface SessionPayload extends JWTPayload {
  userId: string // app_users.id (UUID)
  role: string // 'admin' | 'student'
  status: string // 'approved' | 'pending' | 'rejected'
  tgId: number // Telegram numeric user id
}

export class AuthGuardError extends Error {
  statusCode: number

  constructor(statusCode: number, message: string) {
    super(message)
    this.name = 'AuthGuardError'
    this.statusCode = statusCode
  }
}

/** Normalize the configured public origin before constructing callback URLs. */
export function normalizeAppUrl(appUrl: unknown): string {
  return String(appUrl || 'http://localhost:3000').trim().replace(/\/+$/, '')
}

/** Verify a signed HS256 session JWT string using `secret`. Returns null if invalid/expired. */
export async function verifySessionToken(
  token: string,
  secret: string | Uint8Array,
): Promise<SessionPayload | null> {
  if (!token)
    return null

  try {
    const secretBytes = typeof secret === 'string' ? new TextEncoder().encode(secret) : secret
    const { payload } = await jwtVerify(token, secretBytes, { algorithms: ['HS256'] })
    return payload as SessionPayload
  }
  catch {
    return null
  }
}

/**
 * Pure role & status guard checked after fetching the live user row from DB.
 * Throws AuthGuardError(401) when user is missing, AuthGuardError(403) when
 * not approved or role is forbidden.
 */
export function assertUserAccess(
  user: { id: string, role: string, status: string } | null | undefined,
  requiredRoles?: string[],
): { id: string, role: string, status: string } {
  if (!user) {
    throw new AuthGuardError(401, 'User not found')
  }

  if (user.status !== 'approved') {
    throw new AuthGuardError(403, 'Account not approved')
  }

  if (requiredRoles && !requiredRoles.includes(user.role)) {
    throw new AuthGuardError(403, 'Insufficient permissions')
  }

  return user
}

/** Pure Origin/Referer validation helper for mutating requests. */
export function isAllowedOrigin(
  method: string,
  origin: string | undefined,
  referer: string | undefined,
  appUrl: unknown,
  host = '',
): boolean {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method))
    return true

  const normalizedAppUrl = normalizeAppUrl(appUrl)
  const allowedOrigins = [normalizedAppUrl]

  if (host.startsWith('localhost:') || host.startsWith('127.0.0.1:') || host === 'localhost' || host === '127.0.0.1') {
    allowedOrigins.push(`http://${host}`)
  }

  if (origin) {
    return allowedOrigins.includes(origin)
  }

  if (referer) {
    return allowedOrigins.some(o => referer === o || referer.startsWith(`${o}/`))
  }

  return false
}

/** Extract a Bearer token from an Authorization header, or return null. */
export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader)
    return null
  const match = authHeader.trim().match(/^Bearer\s+(\S+)$/i)
  return match?.[1] || null
}

/**
 * Non-browser Bearer clients (e.g., Flutter mobile app) have no Origin header
 * and no session cookie, so CSRF Origin checks can be bypassed safely only when
 * both Origin and session cookie are absent and a Bearer token is present.
 */
export function canBypassOriginForBearer(
  authHeader: string | undefined,
  origin: string | undefined,
  hasSessionCookie: boolean,
): boolean {
  return extractBearerToken(authHeader) !== null && !origin && !hasSessionCookie
}
