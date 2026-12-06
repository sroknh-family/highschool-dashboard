/**
 * server/utils/oauthStateCrypto.ts
 *
 * Stateless AES-256-GCM encryption for Telegram OAuth `state` so mobile users
 * switching between in-app browsers (Telegram WebView) and Safari/Chrome can
 * complete login seamlessly even when cookies from /start are unavailable.
 *
 * Uses strictly Web-standard crypto.subtle (Cloudflare Workers + Vitest compatible).
 */

const PURPOSE_SALT = 'tg-oauth-state-v1'
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(input: string): Uint8Array | null {
  if (!input || !/^[\w-]+$/.test(input))
    return null
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/')
    const padLen = (4 - (padded.length % 4)) % 4
    const binary = atob(padded + '='.repeat(padLen))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  }
  catch {
    return null
  }
}

async function deriveAesKey(secret: string, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${secret}:${PURPOSE_SALT}`),
  )
  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'AES-GCM' },
    false,
    [usage],
  )
}

interface SealedStatePayload {
  n: string
  v: string
  e: number
}

/** Seal nonce + PKCE verifier into an AES-256-GCM encrypted URL-safe `state` string. */
export async function sealOAuthState(
  secret: string,
  data: { nonce: string, codeVerifier: string },
  ttlSeconds = 600,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (!secret)
    throw new Error('OAuth state secret is required')

  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveAesKey(secret, 'encrypt')
  const payload: SealedStatePayload = {
    n: data.nonce,
    v: data.codeVerifier,
    e: nowSec + ttlSeconds,
  }

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoder.encode(JSON.stringify(payload)),
    ),
  )

  const combined = new Uint8Array(iv.length + ciphertext.length)
  combined.set(iv, 0)
  combined.set(ciphertext, iv.length)
  return toBase64Url(combined)
}

/** Decrypt and verify an encrypted `state` string; returns null if invalid, tampered, or expired. */
export async function unsealOAuthState(
  secret: string,
  sealed: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<{ nonce: string, codeVerifier: string } | null> {
  if (!secret || !sealed)
    return null

  const combined = fromBase64Url(sealed)
  if (!combined || combined.length < 28) // 12-byte IV + 16-byte GCM tag minimum
    return null

  try {
    const iv = new Uint8Array(combined.slice(0, 12))
    const ciphertext = new Uint8Array(combined.slice(12))
    const key = await deriveAesKey(secret, 'decrypt')
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext,
    )
    const parsed = JSON.parse(decoder.decode(decrypted)) as Partial<SealedStatePayload>
    if (
      typeof parsed.n !== 'string'
      || typeof parsed.v !== 'string'
      || typeof parsed.e !== 'number'
      || !parsed.n
      || !parsed.v
      || parsed.e < nowSec
    ) {
      return null
    }
    return { nonce: parsed.n, codeVerifier: parsed.v }
  }
  catch {
    return null
  }
}
