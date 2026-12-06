import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import { TELEGRAM_ISSUER, verifyTelegramIdToken } from '../server/utils/telegramOidc'

let privateKey: CryptoKey
let otherPrivateKey: CryptoKey
let jwks: ReturnType<typeof createLocalJWKSet>

const CLIENT_ID = '9180670769'
const NONCE = 'test-nonce-12345'

beforeAll(async () => {
  const pair = await generateKeyPair('RS256')
  privateKey = pair.privateKey
  const publicJwk = await exportJWK(pair.publicKey)
  publicJwk.alg = 'RS256'
  publicJwk.kid = 'test-kid-1'
  publicJwk.use = 'sig'
  jwks = createLocalJWKSet({ keys: [publicJwk] })

  const otherPair = await generateKeyPair('RS256')
  otherPrivateKey = otherPair.privateKey
})

async function signToken(
  payload: Record<string, unknown>,
  opts: {
    key?: CryptoKey
    iss?: string
    aud?: string
    exp?: string | number
  } = {},
) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'RS256', kid: 'test-kid-1' })
    .setIssuer(opts.iss ?? TELEGRAM_ISSUER)
    .setAudience(opts.aud ?? CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.key ?? privateKey)
}

describe('telegram OIDC ID token validation', () => {
  it('accepts a valid token and extracts numeric telegramId', async () => {
    const token = await signToken({
      id: 1481815475,
      name: 'Teacher Admin',
      preferred_username: 'teacher',
      nonce: NONCE,
    })

    const res = await verifyTelegramIdToken(token, jwks, {
      clientId: CLIENT_ID,
      expectedNonce: NONCE,
    })

    expect(res.telegramId).toBe(1481815475)
    expect(res.claims.name).toBe('Teacher Admin')
  })

  it('handles numeric clientId coerced by Nitro destr()', async () => {
    const token = await signToken({
      id: 1481815475,
      nonce: NONCE,
    })

    const res = await verifyTelegramIdToken(token, jwks, {
      clientId: 9180670769,
      expectedNonce: NONCE,
    })

    expect(res.telegramId).toBe(1481815475)
  })

  it('rejects fake or tampered tokens signed by another key', async () => {
    const fakeToken = await signToken(
      { id: 1481815475, nonce: NONCE },
      { key: otherPrivateKey },
    )

    await expect(
      verifyTelegramIdToken(fakeToken, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow()

    const validToken = await signToken({ id: 1481815475, nonce: NONCE })
    const parts = validToken.split('.')
    const payloadJson = JSON.stringify({
      iss: TELEGRAM_ISSUER,
      aud: CLIENT_ID,
      id: 999999999,
      nonce: NONCE,
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
    const tamperedPayload = btoa(payloadJson)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '')
    const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`

    await expect(
      verifyTelegramIdToken(tampered, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow()
  })

  it('rejects expired tokens', async () => {
    const expiredToken = await signToken(
      { id: 1481815475, nonce: NONCE },
      { exp: Math.floor(Date.now() / 1000) - 60 },
    )

    await expect(
      verifyTelegramIdToken(expiredToken, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow()
  })

  it('rejects wrong audience', async () => {
    const wrongAudToken = await signToken(
      { id: 1481815475, nonce: NONCE },
      { aud: '9999999999' },
    )

    await expect(
      verifyTelegramIdToken(wrongAudToken, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow()
  })

  it('rejects wrong issuer', async () => {
    const wrongIssToken = await signToken(
      { id: 1481815475, nonce: NONCE },
      { iss: 'https://evil.example' },
    )

    await expect(
      verifyTelegramIdToken(wrongIssToken, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow()
  })

  it('rejects missing or mismatched nonce', async () => {
    const wrongNonceToken = await signToken({ id: 1481815475, nonce: 'wrong-nonce' })
    const noNonceToken = await signToken({ id: 1481815475 })

    await expect(
      verifyTelegramIdToken(wrongNonceToken, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow(/Nonce/i)

    await expect(
      verifyTelegramIdToken(noNonceToken, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow(/Nonce/i)
  })

  it('rejects tokens missing numeric Telegram user id', async () => {
    const noIdToken = await signToken({ preferred_username: 'teacher', nonce: NONCE })

    await expect(
      verifyTelegramIdToken(noIdToken, jwks, { clientId: CLIENT_ID, expectedNonce: NONCE }),
    ).rejects.toThrow(/user id/i)
  })

  it('accepts Telegram accounts without @username, display name, or photo', async () => {
    const minimalToken = await signToken({
      id: 5506220846,
      nonce: NONCE,
    })

    const res = await verifyTelegramIdToken(minimalToken, jwks, {
      clientId: CLIENT_ID,
      expectedNonce: NONCE,
    })

    expect(res.telegramId).toBe(5506220846)
    expect(res.claims.preferred_username).toBeUndefined()
    expect(res.claims.name).toBeUndefined()
    expect(res.claims.picture).toBeUndefined()
  })
})
