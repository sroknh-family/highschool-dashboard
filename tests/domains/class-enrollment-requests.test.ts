import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { deleteAppUser, ensureStudentRecordForUser, updateApproval } from '../../server/services/approvals.service'
import {
  cancelClassEnrollmentRequest,
  createClassEnrollmentRequest,
  listClassEnrollmentRequests,
  reviewClassEnrollmentRequest,
} from '../../server/services/classRequests.service'
import { getStudentPortalMe } from '../../server/services/studentPortal.service'
import { updateStudentSelfProfile } from '../../server/services/students.service'
import { updateStudentSelfProfileSchema } from '../../shared/schemas/students'

vi.mock('h3', () => ({
  createError: (input: { statusCode?: number, message?: string }) => {
    const err = new Error(input.message || 'Error') as Error & { statusCode?: number }
    err.statusCode = input.statusCode ?? 500
    return err
  },
}))

type TableName
  = | 'app_users'
    | 'classes'
    | 'students'
    | 'class_enrollment_requests'
    | 'payments'
    | 'receipts'
    | 'documents'
    | 'announcements'
    | 'school_settings'

interface MemoryDb {
  app_users: Array<Record<string, any>>
  classes: Array<Record<string, any>>
  students: Array<Record<string, any>>
  class_enrollment_requests: Array<Record<string, any>>
  payments: Array<Record<string, any>>
  receipts: Array<Record<string, any>>
  documents: Array<Record<string, any>>
  announcements: Array<Record<string, any>>
  school_settings: Array<Record<string, any>>
}

function createMemorySupabase(
  seed: Partial<MemoryDb> = {},
  opts: { missingClassRequestsTable?: boolean } = {},
): SupabaseClient {
  const db: MemoryDb = {
    app_users: seed.app_users ?? [],
    classes: seed.classes ?? [],
    students: seed.students ?? [],
    class_enrollment_requests: seed.class_enrollment_requests ?? [],
    payments: seed.payments ?? [],
    receipts: seed.receipts ?? [],
    documents: seed.documents ?? [],
    announcements: seed.announcements ?? [],
    school_settings: seed.school_settings ?? [
      {
        id: 'default',
        school_name: 'Class Manager',
        teacher_name: null,
        logo_storage_path: null,
        logo_url: null,
        payment_qr_path: null,
        payment_qr_url: null,
        default_currency: 'USD',
        exchange_rate_khr: 4100,
        default_language: 'en',
        default_due_day: 5,
        payment_methods: ['cash', 'bank_transfer', 'khqr'],
        academic_year: '2026-2027',
        last_backup_at: null,
        updated_at: new Date().toISOString(),
      },
    ],
  }

  let seq = 100
  const nextId = (prefix: string) => {
    seq += 1
    return `${prefix}-0000-0000-0000-${String(seq).padStart(12, '0')}`
  }

  function buildTableQuery(table: TableName) {
    if (table === 'class_enrollment_requests' && opts.missingClassRequestsTable) {
      const missingErr = { code: '42P01', message: 'relation "public.class_enrollment_requests" does not exist' }
      const chain: Record<string, any> = {
        select: () => chain,
        insert: () => chain,
        update: () => chain,
        delete: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => ({ data: null, error: missingErr }),
        single: async () => ({ data: null, error: missingErr }),
        then: (resolve: (val: any) => void) => resolve({ data: null, error: missingErr }),
      }
      return chain
    }

    let op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    let payload: any = null
    const filters: Array<(row: Record<string, any>) => boolean> = []
    let orderCol: string | null = null
    let orderAsc = true
    let maxRows: number | null = null

    const run = async (mode: 'many' | 'single' | 'maybeSingle') => {
      const rows = db[table]
      const matching = rows.filter(r => filters.every(fn => fn(r)))

      if (op === 'insert') {
        const created = {
          id: payload.id ?? nextId('10000000'),
          created_at: payload.created_at ?? new Date().toISOString(),
          updated_at: payload.updated_at ?? new Date().toISOString(),
          ...payload,
        }
        rows.push(created)
        if (mode === 'single' || mode === 'maybeSingle')
          return { data: { ...created }, error: null }
        return { data: [{ ...created }], error: null }
      }

      if (op === 'update') {
        const updatedRows: Array<Record<string, any>> = []
        for (const row of matching) {
          Object.assign(row, payload)
          updatedRows.push({ ...row })
        }
        if (mode === 'single')
          return { data: updatedRows[0] ?? null, error: updatedRows[0] ? null : { message: 'Not found' } }
        if (mode === 'maybeSingle')
          return { data: updatedRows[0] ?? null, error: null }
        return { data: updatedRows, error: null }
      }

      if (op === 'delete') {
        const removed: Array<Record<string, any>> = []
        for (let i = rows.length - 1; i >= 0; i--) {
          if (matching.includes(rows[i]!)) {
            removed.unshift({ ...rows[i]! })
            rows.splice(i, 1)
          }
        }
        return { data: removed, error: null }
      }

      let result = matching.map(r => ({ ...r }))
      if (orderCol) {
        const col = orderCol
        result.sort((a, b) => {
          const av = String(a[col] ?? '')
          const bv = String(b[col] ?? '')
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av)
        })
      }
      if (maxRows !== null)
        result = result.slice(0, maxRows)

      if (mode === 'single')
        return { data: result[0] ?? null, error: result[0] ? null : { message: 'Not found' } }
      if (mode === 'maybeSingle')
        return { data: result[0] ?? null, error: null }
      return { data: result, count: result.length, error: null }
    }

    const chain: Record<string, any> = {
      select: () => chain,
      insert: (data: any) => {
        op = 'insert'
        payload = data
        return chain
      },
      update: (data: any) => {
        op = 'update'
        payload = data
        return chain
      },
      delete: () => {
        op = 'delete'
        return chain
      },
      eq: (col: string, val: any) => {
        filters.push(row => row[col] === val)
        return chain
      },
      in: (col: string, vals: any[]) => {
        filters.push(row => vals.includes(row[col]))
        return chain
      },
      order: (col: string, options?: { ascending?: boolean }) => {
        orderCol = col
        orderAsc = options?.ascending ?? true
        return chain
      },
      limit: (n: number) => {
        maxRows = n
        return chain
      },
      single: () => run('single'),
      maybeSingle: () => run('maybeSingle'),
      then: (resolve: (val: any) => void, reject?: (err: any) => void) => run('many').then(resolve, reject),
    }
    return chain
  }

  return {
    from: (table: TableName) => buildTableQuery(table),
  } as unknown as SupabaseClient
}

const ADMIN_ID = '00000000-0000-4000-8000-000000000001'
const STUDENT_USER_1 = '00000000-0000-4000-8000-000000000011'
const STUDENT_USER_2 = '00000000-0000-4000-8000-000000000012'
const CLASS_ACTIVE_ID = '00000000-0000-4000-8000-000000000101'
const CLASS_INACTIVE_ID = '00000000-0000-4000-8000-000000000102'

describe('student auto-creation on approval and class enrollment requests', () => {
  it('auto-creates and links a student record when approving a Telegram user as student', async () => {
    const db = {
      app_users: [
        {
          id: STUDENT_USER_1,
          telegram_id: 2000001,
          name: 'Student Demo',
          username: 'student_demo',
          role: 'student',
          status: 'pending',
        },
      ],
      students: [] as Array<Record<string, any>>,
      classes: [],
    }
    const supabase = createMemorySupabase(db)

    const result = await updateApproval(supabase, ADMIN_ID, STUDENT_USER_1, {
      status: 'approved',
      role: 'student',
    })

    expect(result.ok).toBe(true)
    expect(result.student).toBeTruthy()
    expect(db.app_users[0]!.status).toBe('approved')
    expect(db.students).toHaveLength(1)
    expect(db.students[0]!.full_name).toBe('Student Demo')
    expect(db.students[0]!.contact).toBe('@student_demo')
    expect(db.students[0]!.app_user_id).toBe(STUDENT_USER_1)
    expect(db.students[0]!.class_id).toBeNull()
    expect(db.students[0]!.active).toBe(true)

    // Re-running ensureStudentRecordForUser is idempotent
    const second = await ensureStudentRecordForUser(supabase, STUDENT_USER_1)
    expect(second.id).toBe(db.students[0]!.id)
    expect(db.students).toHaveLength(1)
  })

  it('reactivates existing inactive student row instead of creating duplicates', async () => {
    const db = {
      app_users: [
        {
          id: ADMIN_ID,
          telegram_id: 99,
          name: 'Main Admin',
          role: 'admin',
          status: 'approved',
        },
        {
          id: STUDENT_USER_1,
          telegram_id: 2000002,
          name: 'Sokha Demo',
          username: 'sokha_demo',
          role: 'admin',
          status: 'approved',
        },
      ],
      students: [
        {
          id: '00000000-0000-4000-8000-000000000201',
          full_name: 'Sokha Demo',
          contact: '@sokha_demo',
          active: false,
          app_user_id: STUDENT_USER_1,
          class_id: null,
        },
      ],
    }
    const supabase = createMemorySupabase(db)

    await updateApproval(supabase, ADMIN_ID, STUDENT_USER_1, { role: 'student' })

    expect(db.students).toHaveLength(1)
    expect(db.students[0]!.active).toBe(true)
  })

  it('does not create a student record when approving a user as admin', async () => {
    const db = {
      app_users: [
        {
          id: STUDENT_USER_1,
          telegram_id: 2000003,
          name: 'Teacher Demo',
          username: 'teacher_demo',
          role: 'student',
          status: 'pending',
        },
      ],
      students: [] as Array<Record<string, any>>,
    }
    const supabase = createMemorySupabase(db)

    await updateApproval(supabase, ADMIN_ID, STUDENT_USER_1, {
      status: 'approved',
      role: 'admin',
    })

    expect(db.app_users[0]!.role).toBe('admin')
    expect(db.students).toHaveLength(0)
  })

  it('lets an approved student apply to a class, prevents duplicates, and enrolls on admin approval', async () => {
    const db = {
      app_users: [
        {
          id: STUDENT_USER_1,
          telegram_id: 2000001,
          name: 'Student Demo',
          username: 'student_demo',
          role: 'student',
          status: 'approved',
        },
      ],
      classes: [
        {
          id: CLASS_ACTIVE_ID,
          name: 'Grade 9 - Chemistry (Group A)',
          subject: 'Chemistry',
          grade: 'Grade 9',
          group_name: 'Group A',
          price: 12.5,
          currency: 'USD',
          teacher_name: 'Teacher',
          schedule_time: 'Mon-Wed 5PM',
          active: true,
        },
        {
          id: CLASS_INACTIVE_ID,
          name: 'Grade 8 - Mathematic',
          subject: 'Mathematic',
          grade: 'Grade 8',
          group_name: null,
          price: 10,
          currency: 'USD',
          teacher_name: 'Teacher',
          schedule_time: 'Tue-Thu 5PM',
          active: false,
        },
      ],
      students: [] as Array<Record<string, any>>,
      class_enrollment_requests: [] as Array<Record<string, any>>,
    }
    const supabase = createMemorySupabase(db)

    await expect(
      createClassEnrollmentRequest(supabase, STUDENT_USER_1, { class_id: CLASS_INACTIVE_ID }),
    ).rejects.toMatchObject({ statusCode: 400 })

    const created = await createClassEnrollmentRequest(supabase, STUDENT_USER_1, {
      class_id: CLASS_ACTIVE_ID,
      note: 'Afternoon group please',
    })

    expect(created.status).toBe('pending')
    expect(created.classInfo?.grade).toBe('Grade 9')
    expect(created.studentName).toBe('Student Demo')
    expect(created.note).toBe('Afternoon group please')
    expect(db.students).toHaveLength(1)

    await expect(
      createClassEnrollmentRequest(supabase, STUDENT_USER_1, { class_id: CLASS_ACTIVE_ID }),
    ).rejects.toMatchObject({ statusCode: 409 })

    const reviewed = await reviewClassEnrollmentRequest(supabase, ADMIN_ID, created.id, {
      status: 'approved',
    })

    expect(reviewed.status).toBe('approved')
    expect(db.students[0]!.class_id).toBe(CLASS_ACTIVE_ID)

    // Already enrolled -> cannot re-apply for same class
    await expect(
      createClassEnrollmentRequest(supabase, STUDENT_USER_1, { class_id: CLASS_ACTIVE_ID }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('allows re-applying after rejection and restricts cancellation to the owner of a pending request', async () => {
    const db = {
      app_users: [
        {
          id: STUDENT_USER_1,
          telegram_id: 1,
          name: 'Student One',
          username: 'stud1',
          role: 'student',
          status: 'approved',
        },
        {
          id: STUDENT_USER_2,
          telegram_id: 2,
          name: 'Student Two',
          username: 'stud2',
          role: 'student',
          status: 'approved',
        },
      ],
      classes: [
        {
          id: CLASS_ACTIVE_ID,
          name: 'Grade 12 - Chemistry',
          subject: 'Chemistry',
          grade: 'Grade 12',
          group_name: null,
          price: 15,
          currency: 'USD',
          teacher_name: 'Teacher',
          schedule_time: 'Daily',
          active: true,
        },
      ],
      students: [] as Array<Record<string, any>>,
      class_enrollment_requests: [] as Array<Record<string, any>>,
    }
    const supabase = createMemorySupabase(db)

    const req1 = await createClassEnrollmentRequest(supabase, STUDENT_USER_1, {
      class_id: CLASS_ACTIVE_ID,
    })

    await expect(
      cancelClassEnrollmentRequest(supabase, STUDENT_USER_2, req1.id),
    ).rejects.toMatchObject({ statusCode: 403 })

    const rejected = await reviewClassEnrollmentRequest(supabase, ADMIN_ID, req1.id, {
      status: 'rejected',
    })
    expect(rejected.status).toBe('rejected')
    expect(db.students[0]!.class_id).toBeNull()

    await expect(
      cancelClassEnrollmentRequest(supabase, STUDENT_USER_1, req1.id),
    ).rejects.toMatchObject({ statusCode: 400 })

    // Re-applying after rejection succeeds
    const req2 = await createClassEnrollmentRequest(supabase, STUDENT_USER_1, {
      class_id: CLASS_ACTIVE_ID,
    })
    const cancelled = await cancelClassEnrollmentRequest(supabase, STUDENT_USER_1, req2.id)
    expect(cancelled.status).toBe('cancelled')
  })

  it('degrades gracefully on listing and surfaces migration hint when 0012 is not applied', async () => {
    const supabase = createMemorySupabase(
      {
        app_users: [
          {
            id: STUDENT_USER_1,
            telegram_id: 1,
            name: 'Student One',
            username: 'stud1',
            role: 'student',
            status: 'approved',
          },
        ],
        classes: [
          {
            id: CLASS_ACTIVE_ID,
            name: 'Grade 7 - Mathematic',
            subject: 'Mathematic',
            grade: 'Grade 7',
            active: true,
          },
        ],
        students: [],
      },
      { missingClassRequestsTable: true },
    )

    const list = await listClassEnrollmentRequests(supabase)
    expect(list).toEqual([])

    await expect(
      createClassEnrollmentRequest(supabase, STUDENT_USER_1, { class_id: CLASS_ACTIVE_ID }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('deactivates linked student and cancels pending requests when rejecting an approved user', async () => {
    const db = {
      app_users: [
        {
          id: ADMIN_ID,
          telegram_id: 99,
          name: 'Admin',
          role: 'admin',
          status: 'approved',
        },
        {
          id: STUDENT_USER_1,
          telegram_id: 1,
          name: 'Student One',
          username: 'stud1',
          role: 'student',
          status: 'approved',
        },
      ],
      students: [
        {
          id: '00000000-0000-4000-8000-000000000211',
          full_name: 'Student One',
          active: true,
          app_user_id: STUDENT_USER_1,
          class_id: CLASS_ACTIVE_ID,
        },
      ],
      class_enrollment_requests: [
        {
          id: '00000000-0000-4000-8000-000000000311',
          app_user_id: STUDENT_USER_1,
          student_id: '00000000-0000-4000-8000-000000000211',
          class_id: CLASS_INACTIVE_ID,
          status: 'pending',
        },
      ],
    }
    const supabase = createMemorySupabase(db)

    await updateApproval(supabase, ADMIN_ID, STUDENT_USER_1, { status: 'rejected' })

    expect(db.app_users[1]!.status).toBe('rejected')
    expect(db.students[0]!.active).toBe(false)
    expect(db.class_enrollment_requests[0]!.status).toBe('cancelled')
  })

  it('blocks demoting or deleting the last approved admin but allows changes when another admin exists', async () => {
    const otherAdmin = '00000000-0000-4000-8000-000000000002'
    const dbSingleAdmin = {
      app_users: [
        {
          id: ADMIN_ID,
          telegram_id: 1,
          name: 'Only Admin',
          role: 'admin',
          status: 'approved',
        },
      ],
    }
    const singleAdminSupabase = createMemorySupabase(dbSingleAdmin)

    await expect(
      updateApproval(singleAdminSupabase, otherAdmin, ADMIN_ID, { role: 'student' }),
    ).rejects.toMatchObject({ statusCode: 400 })

    await expect(
      deleteAppUser(singleAdminSupabase, otherAdmin, ADMIN_ID),
    ).rejects.toMatchObject({ statusCode: 400 })

    const dbTwoAdmins = {
      app_users: [
        {
          id: ADMIN_ID,
          telegram_id: 1,
          name: 'Admin One',
          role: 'admin',
          status: 'approved',
        },
        {
          id: otherAdmin,
          telegram_id: 2,
          name: 'Admin Two',
          role: 'admin',
          status: 'approved',
        },
      ],
    }
    const twoAdminSupabase = createMemorySupabase(dbTwoAdmins)

    await expect(deleteAppUser(twoAdminSupabase, otherAdmin, ADMIN_ID)).resolves.toMatchObject({ ok: true })
    expect(dbTwoAdmins.app_users).toHaveLength(1)
  })

  it('enriches currentClassInfo on enrollment requests when student already attends a class', async () => {
    const secondClassId = '00000000-0000-4000-8000-000000000103'
    const db = {
      app_users: [
        {
          id: STUDENT_USER_1,
          telegram_id: 1,
          name: 'Student One',
          username: 'stud1',
          role: 'student',
          status: 'approved',
        },
      ],
      classes: [
        {
          id: CLASS_ACTIVE_ID,
          name: 'Grade 9 - Chemistry',
          subject: 'Chemistry',
          grade: 'Grade 9',
          group_name: 'Group A',
          price: 12.5,
          currency: 'USD',
          active: true,
        },
        {
          id: secondClassId,
          name: 'Grade 9 - Mathematic',
          subject: 'Mathematic',
          grade: 'Grade 9',
          group_name: 'Group B',
          price: 12.5,
          currency: 'USD',
          active: true,
        },
      ],
      students: [
        {
          id: '00000000-0000-4000-8000-000000000222',
          full_name: 'Student One',
          active: true,
          app_user_id: STUDENT_USER_1,
          class_id: CLASS_ACTIVE_ID,
          student_code: 'STU-2026-0005',
        },
      ],
      class_enrollment_requests: [],
    }
    const supabase = createMemorySupabase(db)

    const req = await createClassEnrollmentRequest(supabase, STUDENT_USER_1, {
      class_id: secondClassId,
    })

    expect(req.currentClassInfo?.id).toBe(CLASS_ACTIVE_ID)
    expect(req.classInfo?.id).toBe(secondClassId)
  })

  it('validates student self profile schema safely and updates only permitted profile fields', async () => {
    const parsed = updateStudentSelfProfileSchema.parse({
      full_name: 'Sok Dara',
      contact: '012345678',
      parent_phone: '098765432',
      gender: 'male',
      address: 'Phnom Penh',
      class_id: CLASS_ACTIVE_ID,
      discount_amount: 100,
      is_free_tuition: true,
    })

    expect(parsed).toEqual({
      full_name: 'Sok Dara',
      contact: '012345678',
      parent_phone: '098765432',
      gender: 'male',
      address: 'Phnom Penh',
    })
    expect('class_id' in parsed).toBe(false)
    expect('is_free_tuition' in parsed).toBe(false)

    const db = {
      app_users: [
        {
          id: STUDENT_USER_1,
          telegram_id: 55,
          name: 'Telegram Alias',
          username: 'tgalias',
          role: 'student',
          status: 'approved',
        },
      ],
      students: [] as Array<Record<string, any>>,
    }
    const supabase = createMemorySupabase(db)

    const updated = await updateStudentSelfProfile(supabase, STUDENT_USER_1, parsed)
    expect(updated.full_name).toBe('Sok Dara')
    expect(updated.parent_phone).toBe('098765432')
    expect(db.students[0]!.class_id).toBeNull()
  })

  it('self-heals missing student profile during getStudentPortalMe for approved students', async () => {
    const db = {
      app_users: [
        {
          id: STUDENT_USER_1,
          telegram_id: 77,
          name: 'Sokha Demo',
          username: 'sokha_demo',
          role: 'student',
          status: 'approved',
        },
      ],
      students: [] as Array<Record<string, any>>,
      classes: [],
      payments: [],
      receipts: [],
    }
    const supabase = createMemorySupabase(db)

    const me = await getStudentPortalMe(supabase, STUDENT_USER_1)
    expect(me.student).not.toBeNull()
    expect(me.student?.full_name).toBe('Sokha Demo')
    expect(db.students).toHaveLength(1)
  })
})
