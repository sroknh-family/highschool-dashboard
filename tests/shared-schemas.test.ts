import { createAnnouncementSchema, updateAnnouncementSchema } from '#shared/schemas/announcements'
import { patchApprovalSchema } from '#shared/schemas/approvals'
import { createClassSchema, updateClassSchema } from '#shared/schemas/classes'
import { updateDocumentSchema } from '#shared/schemas/documents'
import { generateInvoicesSchema, resolvePaymentState, upsertPaymentSchema } from '#shared/schemas/payments'
import { reportQuerySchema } from '#shared/schemas/reports'
import { createScheduleSchema } from '#shared/schemas/schedule'
import { updateSchoolSettingsSchema } from '#shared/schemas/settings'
import { createStudentSchema, updateStudentSchema } from '#shared/schemas/students'
import { describe, expect, it } from 'vitest'

const VALID_UUID = '11111111-2222-3333-4444-555555555555'

describe('shared Zod validation schemas', () => {
  it('validates students input and optional class_id', () => {
    expect(createStudentSchema.safeParse({ full_name: 'Alice Nguyen', contact: '555-0101', class_id: VALID_UUID }).success).toBe(true)
    expect(createStudentSchema.safeParse({ full_name: 'Alice Nguyen', class_id: null }).success).toBe(true)
    expect(createStudentSchema.safeParse({ full_name: 'Alice Nguyen', class_id: 'bad-id' }).success).toBe(false)
    expect(createStudentSchema.safeParse({ full_name: '   ' }).success).toBe(false)

    expect(updateStudentSchema.safeParse({ class_id: VALID_UUID }).success).toBe(true)
    expect(updateStudentSchema.safeParse({ class_id: null }).success).toBe(true)
    expect(updateStudentSchema.safeParse({ class_id: 'bad-id' }).success).toBe(false)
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

  it('validates document category and class_id updates', () => {
    expect(updateDocumentSchema.safeParse({ title: 'Week 7 Notes', category: 'notes', class_id: VALID_UUID }).success).toBe(true)
    expect(updateDocumentSchema.safeParse({ class_id: null }).success).toBe(true)
    expect(updateDocumentSchema.safeParse({ class_id: 'not-a-uuid' }).success).toBe(false)
    expect(updateDocumentSchema.safeParse({ category: 'invalid_cat' }).success).toBe(false)
  })

  it('validates class create and update schemas with subject normalization and required grade category', () => {
    const chemParsed = createClassSchema.parse({
      subject: 'chemistry',
      grade: 'Grade 12',
      group_name: 'BacII Evening',
      teacher_name: 'Teacher Sros',
      schedule_time: 'Mon & Wed 18:00–19:30',
      price: '80',
    })
    expect(chemParsed.subject).toBe('Chemistry')
    expect(chemParsed.grade).toBe('Grade 12')
    expect(chemParsed.group_name).toBe('BacII Evening')
    expect(chemParsed.price).toBe(80)
    expect(chemParsed.currency).toBe('USD')
    expect(chemParsed.active).toBe(true)

    const mathParsed = createClassSchema.parse({
      subject: 'math',
      grade: 'Grade 9',
      teacher_name: 'Teacher Sok',
      schedule_time: 'Tue & Thu 17:00',
      price: 50,
    })
    expect(mathParsed.subject).toBe('Mathematic')
    expect(mathParsed.grade).toBe('Grade 9')

    expect(createClassSchema.safeParse({
      subject: 'Mathematic',
      teacher_name: 'Teacher Sros',
      schedule_time: 'Mon 18:00',
      price: 80,
    }).success).toBe(false)

    expect(createClassSchema.safeParse({
      subject: 'Mathematic',
      grade: null,
      teacher_name: 'Teacher Sros',
      schedule_time: 'Mon 18:00',
      price: 80,
    }).success).toBe(false)

    expect(createClassSchema.safeParse({
      subject: 'Physics',
      grade: 'Grade 12',
      teacher_name: 'Teacher Sros',
      schedule_time: 'Mon 18:00',
      price: 80,
    }).success).toBe(false)

    expect(createClassSchema.safeParse({
      subject: 'Mathematic',
      grade: 'Grade 1',
      teacher_name: 'Teacher Sros',
      schedule_time: 'Mon 18:00',
      price: 80,
    }).success).toBe(false)

    expect(createClassSchema.safeParse({
      subject: 'Mathematic',
      grade: 'Grade 8',
      teacher_name: 'Teacher Sros',
      schedule_time: 'Mon 18:00',
      price: -10,
    }).success).toBe(false)

    expect(updateClassSchema.safeParse({ subject: 'mathematics', grade: 'Grade 11', group_name: 'Group A', price: 95, active: false }).success).toBe(true)
  })

  it('validates announcement create and update schemas', () => {
    const parsed = createAnnouncementSchema.parse({ title: 'Exam Friday', body: 'Chapters 1-3' })
    expect(parsed.category).toBe('general')
    expect(parsed.published).toBe(true)
    expect(parsed.pinned).toBe(false)

    expect(createAnnouncementSchema.safeParse({
      title: 'Chemistry Midterm',
      body: 'Bring periodic table.',
      category: 'exam',
      class_id: VALID_UUID,
    }).success).toBe(true)
    expect(createAnnouncementSchema.safeParse({
      title: 'Holiday',
      body: 'No class Friday.',
      class_id: null,
    }).success).toBe(true)
    expect(createAnnouncementSchema.safeParse({
      title: 'Bad Class',
      body: 'Test',
      class_id: 'not-a-uuid',
    }).success).toBe(false)

    expect(updateAnnouncementSchema.safeParse({ category: 'exam', pinned: true, class_id: VALID_UUID }).success).toBe(true)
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

    expect(patchApprovalSchema.safeParse({
      status: 'approved',
      role: 'student',
      createStudent: {
        full_name: 'Ah joy',
        contact: '092828882',
        class_id: VALID_UUID,
      },
    }).success).toBe(true)

    expect(patchApprovalSchema.safeParse({
      status: 'approved',
      role: 'student',
      createStudent: {
        full_name: 'Ah joy',
        class_id: null,
      },
    }).success).toBe(true)

    expect(patchApprovalSchema.safeParse({
      status: 'approved',
      role: 'student',
      createStudent: {
        full_name: 'Ah joy',
        class_id: 'bad-id',
      },
    }).success).toBe(false)
  })

  it('validates upgraded student, payment waiver/overdue, settings, and report schemas', () => {
    expect(createStudentSchema.safeParse({
      full_name: 'Sokha Dara',
      student_code: 'STU-2026-0001',
      gender: 'female',
      parent_phone: '012345678',
      address: 'Phnom Penh',
      enrollment_date: '2026-12-01',
      study_time: '4:00 PM - 5:00 PM',
      custom_fee_override: 45,
      discount_amount: 5,
      is_free_tuition: false,
      class_id: VALID_UUID,
    }).success).toBe(true)

    expect(createStudentSchema.safeParse({
      full_name: 'Bad Date',
      enrollment_date: '2026/12/01',
    }).success).toBe(false)

    expect(generateInvoicesSchema.safeParse({ month: '2026-12' }).success).toBe(true)
    expect(generateInvoicesSchema.safeParse({ month: '2026-130' }).success).toBe(false)

    expect(upsertPaymentSchema.safeParse({
      studentId: VALID_UUID,
      month: '2026-12',
      amount: 80,
      paidAmount: 40,
      paymentMethod: 'khqr',
      referenceNo: 'TXN-9988',
      status: 'partial',
    }).success).toBe(true)

    expect(resolvePaymentState(80, 0, 'waived')).toEqual({
      amount: 0,
      paidAmount: 0,
      remaining: 0,
      status: 'waived',
    })

    expect(resolvePaymentState(80, 20, 'partial', {
      dueDate: '2026-12-05',
      today: '2026-12-10',
    })).toEqual({
      amount: 80,
      paidAmount: 20,
      remaining: 60,
      status: 'overdue',
    })

    expect(updateSchoolSettingsSchema.safeParse({
      school_name: 'Newton Academy',
      default_currency: 'KHR',
      exchange_rate_khr: 4100,
      default_language: 'km',
      default_due_day: 10,
      payment_methods: ['cash', 'khqr'],
    }).success).toBe(true)

    expect(updateSchoolSettingsSchema.safeParse({
      default_due_day: 31,
    }).success).toBe(false)

    expect(reportQuerySchema.safeParse({
      from: '2026-01-01',
      to: '2026-12-31',
      classId: VALID_UUID,
    }).success).toBe(true)
  })
})
