/**
 * server/utils/mobileCode.ts
 *
 * Stateless HMAC-SHA256 one-time login codes (`XXXX-XXXX`) for the Android
 * admin app using Web-standard crypto.subtle (Cloudflare Workers compatible).
 */
import { constantTimeEqual } from './telegramBot'

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ' // 32 unambiguous chars
export const MOBILE_CODE_STEP_MS = 5 * 60 * 1000 // 5 minutes per bucket

/** Normalize user-entered code by stripping whitespace/hyphens and uppercasing. */
export function normalizeMobileCode(raw: string): string {
  return String(raw || '').replace(/[\s-]+/g, '').toUpperCase()
}

/** Derive an 8-character Crockford-style code formatted as XXXX-XXXX for a given time bucket. */
export async function deriveMobileLoginCode(
  secret: string,
  userId: string,
  bucket: number,
): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`mobile-login:${userId}:${bucket}`),
  )
  const bytes = new Uint8Array(signature)
  let rawCode = ''
  for (let i = 0; i < 8; i++) {
    rawCode += CODE_ALPHABET[(bytes[i] ?? 0) & 31]
  }
  return `${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}`
}

/** Generate a login code valid for 5–10 minutes (current + previous 5-min bucket). */
export async function generateMobileLoginCode(
  secret: string,
  userId: string,
  nowMs = Date.now(),
): Promise<{ code: string, expiresAt: string }> {
  const bucket = Math.floor(nowMs / MOBILE_CODE_STEP_MS)
  const code = await deriveMobileLoginCode(secret, userId, bucket)
  const expiresAt = new Date((bucket + 2) * MOBILE_CODE_STEP_MS).toISOString()
  return { code, expiresAt }
}

/** Verify a user-entered code against the current or previous 5-minute bucket. */
export async function verifyMobileLoginCode(
  secret: string,
  userId: string,
  rawCode: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const normalized = normalizeMobileCode(rawCode)
  if (normalized.length !== 8)
    return false
  for (const ch of normalized) {
    if (!CODE_ALPHABET.includes(ch))
      return false
  }

  const bucket = Math.floor(nowMs / MOBILE_CODE_STEP_MS)
  const [currentCode, prevCode] = await Promise.all([
    deriveMobileLoginCode(secret, userId, bucket),
    deriveMobileLoginCode(secret, userId, bucket - 1),
  ])

  return (
    constantTimeEqual(normalized, normalizeMobileCode(currentCode))
    || constantTimeEqual(normalized, normalizeMobileCode(prevCode))
  )
}
