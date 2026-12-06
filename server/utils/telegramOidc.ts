/**
 * server/utils/telegramOidc.ts
 *
 * Pure, testable helpers for validating Telegram OpenID Connect ID tokens
 * with `jose` (signature, issuer, audience, expiry, nonce, and numeric user id).
 */
import type { JWTPayload } from 'jose'
import { jwtVerify } from 'jose'

export const TELEGRAM_ISSUER = 'https://oauth.telegram.org'

/** Claims expected from Telegram's OIDC id_token */
export interface TelegramClaims extends JWTPayload {
  id?: number | string // Present when the profile scope is granted
  sub?: string // OIDC subject, present with the openid scope
  name?: string // Display name
  preferred_username?: string // @username (may be absent)
  picture?: string // Profile photo URL
}

/** Parse the numeric Telegram user id from `claims.id` (never from @username or sub). */
export function parseTelegramUserId(rawId: unknown): number | null {
  if (typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId > 0) {
    return rawId
  }
  if (typeof rawId === 'string' && /^\d+$/.test(rawId)) {
    const parsed = Number(rawId)
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed
    }
  }
  return null
}

/**
 * Cryptographically verify a Telegram OIDC ID token and its required claims:
 * signature (via keyResolver), iss, aud (always coerced to string), exp, nonce, and numeric id.
 */
export async function verifyTelegramIdToken(
  idToken: string,
  keyResolver: Parameters<typeof jwtVerify>[1],
  opts: { clientId: string | number, expectedNonce: string },
): Promise<{ claims: TelegramClaims, telegramId: number }> {
  const audience = String(opts.clientId ?? '').trim()
  if (!audience) {
    throw new Error('Telegram client ID is required')
  }

  const { payload } = await jwtVerify<TelegramClaims>(idToken, keyResolver, {
    issuer: TELEGRAM_ISSUER,
    audience,
  })

  if (!payload.nonce || payload.nonce !== opts.expectedNonce) {
    const err = new Error('Nonce mismatch – possible replay attack') as Error & { code?: string }
    err.code = 'ERR_NONCE_MISMATCH'
    throw err
  }

  const telegramId = parseTelegramUserId(payload.id ?? payload.sub)
  if (!telegramId) {
    const err = new Error('Missing Telegram user id in token') as Error & { code?: string }
    err.code = 'ERR_MISSING_TELEGRAM_ID'
    throw err
  }

  return { claims: payload, telegramId }
}
