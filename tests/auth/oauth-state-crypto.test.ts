import { describe, expect, it } from 'vitest'
import { sealOAuthState, unsealOAuthState } from '../../server/utils/oauthStateCrypto'

const SECRET = 'oauth-state-secret-key-at-least-32-bytes!'

describe('encrypted stateless OAuth state', () => {
  it('seals and unseals nonce and PKCE verifier in a compact URL-safe token', async () => {
    const t0 = 1_796_530_000
    const sealed = await sealOAuthState(
      SECRET,
      { nonce: 'nonce_abc_123', codeVerifier: 'verifier_xyz_456_789_000_111_222_333_444' },
      600,
      t0,
    )

    expect(sealed).toMatch(/^[\w-]+$/)
    expect(sealed.length).toBeLessThan(220)

    const result = await unsealOAuthState(SECRET, sealed, t0 + 10)
    expect(result).toEqual({
      nonce: 'nonce_abc_123',
      codeVerifier: 'verifier_xyz_456_789_000_111_222_333_444',
    })
  })

  it('rejects expired, tampered, wrong-secret, and malformed states', async () => {
    const t0 = 1_796_530_000
    const sealed = await sealOAuthState(
      SECRET,
      { nonce: 'n1', codeVerifier: 'v1' },
      600,
      t0,
    )

    // Expired
    expect(await unsealOAuthState(SECRET, sealed, t0 + 601)).toBeNull()

    // Tampered character
    const mid = Math.floor(sealed.length / 2)
    const swappedChar = sealed[mid] === 'A' ? 'B' : 'A'
    const tampered = `${sealed.slice(0, mid)}${swappedChar}${sealed.slice(mid + 1)}`
    expect(await unsealOAuthState(SECRET, tampered, t0 + 1)).toBeNull()

    // Wrong secret
    expect(await unsealOAuthState('wrong-secret-key-at-least-32-bytes!!', sealed, t0 + 1)).toBeNull()

    // Malformed strings
    expect(await unsealOAuthState(SECRET, '', t0)).toBeNull()
    expect(await unsealOAuthState(SECRET, 'not!valid!base64url', t0)).toBeNull()
    expect(await unsealOAuthState(SECRET, 'abc', t0)).toBeNull()
  })
})
