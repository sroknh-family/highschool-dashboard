import { createAnnouncementSchema, updateAnnouncementSchema } from '#shared/schemas/announcements'
import { patchApprovalSchema } from '#shared/schemas/approvals'
import { updateDocumentSchema } from '#shared/schemas/documents'
import { resolvePaymentState, upsertPaymentSchema } from '#shared/schemas/payments'
import { createScheduleSchema } from '#shared/schemas/schedule'
import { createStudentSchema } from '#shared/schemas/students'
import { describe, expect, it } from 'vitest'

const VALID_UUID = '11111111-2222-3333-4444-555555555555'

describe('shared Zod validation schemas', () => {
  it('validates students input', () => {
    expect(createStudentSchema.safeParse({ full_name: 'Alice Nguyen', contact: '555-0101' }).success).toBe(true)
    expect(createStudentSchema.safeParse({ full_name: '   ' }).success).toBe(false)
  })

  it('validates payments input and resolves partial, paid, and unpaid states', () => {
    expect(upsertPaymentSchema.safeParse({
      studentId: VALID_UUID,
      month: '2026-12',
      amount: 80,
      paidAmount: 40,
      status: 'partial',
    }).success).toBe(true)

    expect(upsertPaymentSchema.safeParse({
      studentId: VALID_UUID,
      month: '2026-12',
      amount: -5,
      status: 'paid',
    }).success).toBe(false)

    expect(resolvePaymentState(80, 0)).toEqual({
      amount: 80,
      paidAmount: 0,
      remaining: 80,
      status: 'unpaid',
    })

    expect(resolvePaymentState(80, 40)).toEqual({
      amount: 80,
      paidAmount: 40,
      remaining: 40,
      status: 'partial',
    })

    expect(resolvePaymentState(80, 80)).toEqual({
      amount: 80,
      paidAmount: 80,
      remaining: 0,
      status: 'paid',
    })

    expect(resolvePaymentState(80, undefined, 'paid')).toEqual({
      amount: 80,
      paidAmount: 80,
      remaining: 0,
      status: 'paid',
    })
  })

  it('validates document category updates', () => {
    expect(updateDocumentSchema.safeParse({ title: 'Week 7 Notes', category: 'notes' }).success).toBe(true)
    expect(updateDocumentSchema.safeParse({ category: 'invalid_cat' }).success).toBe(false)
  })

  it('validates announcement create and update schemas', () => {
    const parsed = createAnnouncementSchema.parse({ title: 'Exam Friday', body: 'Chapters 1-3' })
    expect(parsed.category).toBe('general')
    expect(parsed.published).toBe(true)
    expect(parsed.pinned).toBe(false)

    expect(updateAnnouncementSchema.safeParse({ category: 'exam', pinned: true }).success).toBe(true)
    expect(updateAnnouncementSchema.safeParse({ category: 'unknown' }).success).toBe(false)
  })

  it('validates schedule and approval schemas', () => {
    expect(createScheduleSchema.safeParse({
      weekday: 2,
      start_time: '18:00',
      end_time: '19:30',
      room: 'Room 204',
    }).success).toBe(true)

    expect(createScheduleSchema.safeParse({
      weekday: 9,
      start_time: '18:00',
      end_time: '19:30',
    }).success).toBe(false)

    expect(patchApprovalSchema.safeParse({
      status: 'approved',
      role: 'student',
      studentId: null,
    }).success).toBe(true)
  })
})
