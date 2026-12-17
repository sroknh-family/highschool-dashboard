import { SignJWT } from 'jose'
import { describe, expect, it } from 'vitest'
import { assertUserAccess, canBypassOriginForBearer, extractBearerToken, isAllowedOrigin, verifySessionToken } from '../../server/utils/authGuard'

const SECRET = 'super-secret-test-key-at-least-32-bytes'

async function makeSessionToken(
  payload: Record<string, unknown>,
  opts: { secret?: string, exp?: string | number } = {},
) {
  const secretBytes = new TextEncoder().encode(opts.secret ?? SECRET)
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '7d')
    .sign(secretBytes)
}

describe('session token verification & role guard', () => {
  it('returns null for missing, tampered, wrong-secret, or expired session tokens', async () => {
    expect(await verifySessionToken('', SECRET)).toBeNull()
    expect(await verifySessionToken('not-a-jwt', SECRET)).toBeNull()

    const wrongSecretToken = await makeSessionToken(
      { userId: 'u1', role: 'admin', status: 'approved', tgId: 123 },
      { secret: 'wrong-secret-key-at-least-32-bytes!' },
    )
    expect(await verifySessionToken(wrongSecretToken, SECRET)).toBeNull()

    const expiredToken = await makeSessionToken(
      { userId: 'u1', role: 'admin', status: 'approved', tgId: 123 },
      { exp: Math.floor(Date.now() / 1000) - 30 },
    )
    expect(await verifySessionToken(expiredToken, SECRET)).toBeNull()

    const validToken = await makeSessionToken({ userId: 'u1', role: 'admin', status: 'approved', tgId: 123 })
    const parsed = await verifySessionToken(validToken, SECRET)
    expect(parsed?.userId).toBe('u1')
  })

  it('throws 401 when no user record exists', () => {
    expect(() => assertUserAccess(null)).toThrowError(
      expect.objectContaining({ statusCode: 401 }),
    )
  })

  it('throws 403 for pending (unapproved) and rejected users', () => {
    expect(() => assertUserAccess({ id: 'u1', role: 'student', status: 'pending' })).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    )
    expect(() => assertUserAccess({ id: 'u2', role: 'student', status: 'rejected' })).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    )
  })

  it('throws 403 when an approved student calls an admin-only endpoint', () => {
    expect(() =>
      assertUserAccess({ id: 'u1', role: 'student', status: 'approved' }, ['admin']),
    ).toThrowError(expect.objectContaining({ statusCode: 403 }))
  })

  it('allows approved students on student-safe endpoints and approved admins on admin endpoints', () => {
    expect(
      assertUserAccess({ id: 'u1', role: 'student', status: 'approved' }),
    ).toEqual({ id: 'u1', role: 'student', status: 'approved' })

    expect(
      assertUserAccess({ id: 'u2', role: 'admin', status: 'approved' }, ['admin']),
    ).toEqual({ id: 'u2', role: 'admin', status: 'approved' })
  })

  it('enforces strict Origin checks on mutating requests', () => {
    const appUrl = 'https://dashboard.sanghakh122333.workers.dev'

    expect(isAllowedOrigin('GET', undefined, undefined, appUrl)).toBe(true)
    expect(isAllowedOrigin('POST', appUrl, undefined, appUrl)).toBe(true)
    expect(isAllowedOrigin('POST', 'https://evil.example', undefined, appUrl)).toBe(false)
    expect(isAllowedOrigin('DELETE', `${appUrl}.evil.com`, undefined, appUrl)).toBe(false)
    expect(isAllowedOrigin('POST', undefined, undefined, appUrl)).toBe(false)
    expect(isAllowedOrigin('POST', undefined, `${appUrl}/admin/students`, appUrl)).toBe(true)
    expect(isAllowedOrigin('POST', 'http://localhost:3000', undefined, appUrl, 'localhost:3000')).toBe(true)
  })

  it('extracts Bearer tokens and bypasses Origin check only for cookie-less Bearer requests', () => {
    expect(extractBearerToken(undefined)).toBeNull()
    expect(extractBearerToken('Basic abc')).toBeNull()
    expect(extractBearerToken('Bearer my.jwt.token')).toBe('my.jwt.token')
    expect(extractBearerToken('bearer   tok123  ')).toBe('tok123')

    expect(canBypassOriginForBearer('Bearer tok', undefined, false)).toBe(true)
    expect(canBypassOriginForBearer('Bearer tok', 'https://evil.example', false)).toBe(false)
    expect(canBypassOriginForBearer('Bearer tok', undefined, true)).toBe(false)
    expect(canBypassOriginForBearer(undefined, undefined, false)).toBe(false)
  })
})
