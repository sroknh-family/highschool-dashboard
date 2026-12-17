import { describe, expect, it } from 'vitest'
import { generateMobileLoginCode, MOBILE_CODE_STEP_MS, normalizeMobileCode, verifyMobileLoginCode } from '../../server/utils/mobileCode'
import { patchApprovalSchema } from '../../shared/schemas/approvals'

const SECRET = 'mobile-code-test-secret-at-least-32-bytes'
const USER_ID = '839e607c-0609-472b-86f5-04193cfdd237'

describe('stateless mobile login code utilities', () => {
  it('generates XXXX-XXXX code and verifies current & previous buckets with flexible formatting', async () => {
    const t0 = 1_796_300_000_000
    const { code, expiresAt } = await generateMobileLoginCode(SECRET, USER_ID, t0)

    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/)
    expect(Date.parse(expiresAt)).toBeGreaterThan(t0)

    expect(await verifyMobileLoginCode(SECRET, USER_ID, code, t0)).toBe(true)
    // Case-insensitive and hyphen-free input from mobile keyboard
    expect(await verifyMobileLoginCode(SECRET, USER_ID, normalizeMobileCode(code).toLowerCase(), t0)).toBe(true)
    // Still valid in the next 5-minute bucket
    expect(await verifyMobileLoginCode(SECRET, USER_ID, code, t0 + MOBILE_CODE_STEP_MS)).toBe(true)
    // Expired after two full buckets
    expect(await verifyMobileLoginCode(SECRET, USER_ID, code, t0 + MOBILE_CODE_STEP_MS * 2)).toBe(false)
    // Wrong user or secret
    expect(await verifyMobileLoginCode(SECRET, '00000000-0000-4000-8000-000000000001', code, t0)).toBe(false)
    expect(await verifyMobileLoginCode('different-secret-key-32-bytes-long', USER_ID, code, t0)).toBe(false)
  })

  it('rejects malformed codes cleanly', async () => {
    expect(await verifyMobileLoginCode(SECRET, USER_ID, 'SHORT', Date.now())).toBe(false)
    expect(await verifyMobileLoginCode(SECRET, USER_ID, '0000-1111', Date.now())).toBe(false)
  })

  it('validates createStudent payload inside patchApprovalSchema', () => {
    const ok = patchApprovalSchema.safeParse({
      status: 'approved',
      role: 'student',
      createStudent: {
        full_name: 'Sokha Dara',
        contact: '012 345 678',
      },
    })
    expect(ok.success).toBe(true)

    const bad = patchApprovalSchema.safeParse({
      status: 'approved',
      createStudent: {
        full_name: '   ',
      },
    })
    expect(bad.success).toBe(false)
  })
})
