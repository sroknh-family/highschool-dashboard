import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { listClasses } from '../../server/services/classes.service'
import { createClassEnrollmentRequest, reviewClassEnrollmentRequest } from '../../server/services/classRequests.service'
import { generateMonthlyInvoices, getPaymentsByMonth, upsertPayment } from '../../server/services/payments.service'
import { removeStudentFromClass } from '../../server/services/studentClasses.service'
import { getStudentPortalMe } from '../../server/services/studentPortal.service'
import { createStudent, getStudentAccessScopeForUser, getStudentClassIdsForUser, listStudents, updateStudent } from '../../server/services/students.service'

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
    | 'student_classes'
    | 'class_enrollment_requests'
    | 'payments'
    | 'receipts'
    | 'documents'
    | 'school_settings'

interface MemoryDb {
  app_users: Array<Record<string, any>>
  classes: Array<Record<string, any>>
  students: Array<Record<string, any>>
  student_classes: Array<Record<string, any>>
  class_enrollment_requests: Array<Record<string, any>>
  payments: Array<Record<string, any>>
  receipts: Array<Record<string, any>>
  documents: Array<Record<string, any>>
  school_settings: Array<Record<string, any>>
}

function createMultiClassSupabase(
  seed: Partial<MemoryDb> = {},
  opts: { missingStudentClassesTable?: boolean } = {},
): SupabaseClient {
  const db: MemoryDb = {
    app_users: seed.app_users ?? [],
    classes: seed.classes ?? [],
    students: seed.students ?? [],
    student_classes: seed.student_classes ?? [],
    class_enrollment_requests: seed.class_enrollment_requests ?? [],
    payments: seed.payments ?? [],
    receipts: seed.receipts ?? [],
    documents: seed.documents ?? [],
    school_settings: seed.school_settings ?? [
      {
        id: 'default',
        school_name: 'Class Manager',
        default_currency: 'USD',
        exchange_rate_khr: 4100,
        default_language: 'en',
        default_due_day: 5,
        payment_methods: ['cash', 'bank_transfer', 'khqr'],
        academic_year: '2026-2027',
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
    if (table === 'student_classes' && opts.missingStudentClassesTable) {
      const missingErr = { code: '42P01', message: 'relation "public.student_classes" does not exist' }
      const errChain: Record<string, any> = {
        select: () => errChain,
        insert: () => errChain,
        upsert: () => errChain,
        update: () => errChain,
        delete: () => errChain,
        eq: () => errChain,
        in: () => errChain,
        order: () => errChain,
        limit: () => errChain,
        maybeSingle: async () => ({ data: null, error: missingErr }),
        single: async () => ({ data: null, error: missingErr }),
        then: (resolve: (val: any) => void) => resolve({ data: null, error: missingErr }),
      }
      return errChain
    }

    let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
    let payload: any = null
    let conflictCols: string[] = []
    const filters: Array<(row: Record<string, any>) => boolean> = []
    let orderCol: string | null = null
    let orderAsc = true
    let maxRows: number | null = null

    const run = async (mode: 'many' | 'single' | 'maybeSingle') => {
      const rows = db[table]
      const matching = rows.filter(r => filters.every(fn => fn(r)))

      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload]
        const inserted = items.map((item) => {
          const created = {
            id: item.id ?? nextId('20000000'),
            enrolled_at: item.enrolled_at ?? new Date().toISOString(),
            created_at: item.created_at ?? new Date().toISOString(),
            updated_at: item.updated_at ?? new Date().toISOString(),
            ...item,
          }
          rows.push(created)
          return { ...created }
        })
        if (mode === 'single' || mode === 'maybeSingle')
          return { data: inserted[0] ?? null, error: null }
        return { data: inserted, error: null }
      }

      if (op === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload]
        const out: Array<Record<string, any>> = []
        for (const item of items) {
          const existing = rows.find(r =>
            conflictCols.length > 0 && conflictCols.every(col => r[col] === item[col]),
          )
          if (existing) {
            Object.assign(existing, item)
            out.push({ ...existing })
          }
          else {
            const created = {
              id: item.id ?? nextId('20000000'),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              ...item,
            }
            rows.push(created)
            out.push({ ...created })
          }
        }
        if (mode === 'single' || mode === 'maybeSingle')
          return { data: out[0] ?? null, error: null }
        return { data: out, error: null }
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
      upsert: (data: any, options?: { onConflict?: string }) => {
        op = 'upsert'
        payload = data
        conflictCols = options?.onConflict ? options.onConflict.split(',').map(s => s.trim()) : []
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
const STUDENT_USER_ID = '00000000-0000-4000-8000-000000000010'
const CLASS_CHEM_9 = '00000000-0000-4000-8000-000000000101'
const CLASS_MATH_10 = '00000000-0000-4000-8000-000000000102'

describe('many-to-many student multi-class enrollment', () => {
  it('enrolls one student in multiple classes via createStudent, add/remove, and enrollment approval without overwriting', async () => {
    const db: Partial<MemoryDb> = {
      app_users: [
        {
          id: STUDENT_USER_ID,
          telegram_id: 5001,
          name: 'Sokha',
          username: 'sokha',
          role: 'student',
          status: 'approved',
        },
      ],
      classes: [
        {
          id: CLASS_CHEM_9,
          subject: 'Chemistry',
          grade: 'Grade 9',
          group_name: 'Morning',
          teacher_name: 'Teacher',
          schedule_time: 'Mon-Wed 7:00 AM',
          price: 12.5,
          currency: 'USD',
          active: true,
        },
        {
          id: CLASS_MATH_10,
          subject: 'Mathematic',
          grade: 'Grade 10',
          group_name: 'Evening',
          teacher_name: 'Teacher',
          schedule_time: 'Tue-Thu 5:30 PM',
          price: 15,
          currency: 'USD',
          active: true,
        },
      ],
      students: [],
      student_classes: [],
      class_enrollment_requests: [],
    }
    const supabase = createMultiClassSupabase(db)

    // Create student enrolled directly in Chemistry
    const created = await createStudent(supabase, {
      full_name: 'Sokha',
      class_ids: [CLASS_CHEM_9],
    })
    await updateStudent(supabase, String(created.id), { app_user_id: STUDENT_USER_ID })

    expect(created.class_id).toBe(CLASS_CHEM_9)
    expect(db.student_classes).toHaveLength(1)

    // Duplicate request for already-enrolled Chemistry fails with 400
    await expect(
      createClassEnrollmentRequest(supabase, STUDENT_USER_ID, { class_id: CLASS_CHEM_9 }),
    ).rejects.toMatchObject({ statusCode: 400 })

    // Applying for 2nd class (Mathematic Grade 10) includes currentClasses and succeeds
    const req2 = await createClassEnrollmentRequest(supabase, STUDENT_USER_ID, { class_id: CLASS_MATH_10 })
    expect(req2.currentClasses.map(c => c.id)).toEqual([CLASS_CHEM_9])

    // Approving 2nd class adds CLASS_MATH_10 WITHOUT removing CLASS_CHEM_9
    await reviewClassEnrollmentRequest(supabase, ADMIN_ID, req2.id, { status: 'approved' })

    const classIds = await getStudentClassIdsForUser(supabase, STUDENT_USER_ID)
    expect(classIds).toEqual([CLASS_CHEM_9, CLASS_MATH_10])

    const scope = await getStudentAccessScopeForUser(supabase, STUDENT_USER_ID)
    expect(scope.grades).toEqual(['Grade 9', 'Grade 10'])

    const listed = await listStudents(supabase, '', { classId: CLASS_MATH_10 })
    expect(listed).toHaveLength(1)
    expect(listed[0]!.classIds).toEqual([CLASS_CHEM_9, CLASS_MATH_10])
    expect(listed[0]!.classes).toHaveLength(2)

    const classCards = await listClasses(supabase)
    expect(classCards.find(c => c.id === CLASS_CHEM_9)?.studentCount).toBe(1)
    expect(classCards.find(c => c.id === CLASS_MATH_10)?.studentCount).toBe(1)

    // Removing the primary class shifts students.class_id to the remaining class cleanly
    const remaining = await removeStudentFromClass(supabase, String(created.id), CLASS_CHEM_9)
    expect(remaining).toEqual([CLASS_MATH_10])
    expect(db.students![0]!.class_id).toBe(CLASS_MATH_10)
  })

  it('combines monthly tuition across all enrolled classes in payments, invoices, receipts, and student portal', async () => {
    const currentMonth = new Date().toISOString().slice(0, 7)
    const studentId = '00000000-0000-4000-8000-000000000201'
    const db: Partial<MemoryDb> = {
      app_users: [
        {
          id: STUDENT_USER_ID,
          telegram_id: 5002,
          name: 'Dara',
          role: 'student',
          status: 'approved',
        },
      ],
      classes: [
        {
          id: CLASS_CHEM_9,
          subject: 'Chemistry',
          grade: 'Grade 9',
          group_name: null,
          teacher_name: 'Teacher',
          schedule_time: 'Mon 7AM',
          price: 12.5,
          currency: 'USD',
          active: true,
        },
        {
          id: CLASS_MATH_10,
          subject: 'Mathematic',
          grade: 'Grade 10',
          group_name: null,
          teacher_name: 'Teacher',
          schedule_time: 'Tue 5PM',
          price: 15,
          currency: 'USD',
          active: true,
        },
      ],
      students: [
        {
          id: studentId,
          full_name: 'Dara',
          student_code: 'STU-2026-0001',
          active: true,
          app_user_id: STUDENT_USER_ID,
          class_id: CLASS_CHEM_9,
          discount_amount: 2.5,
          is_free_tuition: false,
        },
      ],
      student_classes: [
        { student_id: studentId, class_id: CLASS_CHEM_9 },
        { student_id: studentId, class_id: CLASS_MATH_10 },
      ],
      payments: [],
      receipts: [],
    }
    const supabase = createMultiClassSupabase(db)

    // Combined price: 12.5 + 15 - 2.5 discount = 25.00
    const portalBefore = await getStudentPortalMe(supabase, STUDENT_USER_ID)
    expect(portalBefore.student?.classes).toHaveLength(2)
    expect(portalBefore.currentPayment?.amount).toBe(25)

    const monthBefore = await getPaymentsByMonth(supabase, currentMonth)
    expect(monthBefore.monthlyTotalExpected).toBe(25)
    expect(monthBefore.items[0]!.classes).toHaveLength(2)

    // Filter by 2nd class still matches this student
    const gen = await generateMonthlyInvoices(supabase, currentMonth)
    expect(gen.createdCount).toBe(1)
    expect(db.payments![0]!.amount).toBe(25)

    // Recording payment issues receipt listing both classes
    const saved = await upsertPayment(supabase, {
      studentId,
      month: currentMonth,
      amount: 25,
      paidAmount: 25,
      currency: 'USD',
      paymentMethod: 'khqr',
    })
    expect(saved.receipt?.class_name_snapshot).toContain('Chemistry · Grade 9')
    expect(saved.receipt?.class_name_snapshot).toContain('Mathematic · Grade 10')
  })

  it('allows single-class updates without 0013 and surfaces clear hint when assigning multiple classes before 0013', async () => {
    const db: Partial<MemoryDb> = {
      students: [
        {
          id: '00000000-0000-4000-8000-000000000301',
          full_name: 'Bora',
          active: true,
          class_id: null,
        },
      ],
    }
    const supabase = createMultiClassSupabase(db, { missingStudentClassesTable: true })

    // 1 class works via legacy students.class_id
    await updateStudent(supabase, '00000000-0000-4000-8000-000000000301', {
      class_ids: [CLASS_CHEM_9],
    })
    expect(db.students![0]!.class_id).toBe(CLASS_CHEM_9)

    // >1 class gives actionable 0013 migration hint
    await expect(
      updateStudent(supabase, '00000000-0000-4000-8000-000000000301', {
        class_ids: [CLASS_CHEM_9, CLASS_MATH_10],
      }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })
})
