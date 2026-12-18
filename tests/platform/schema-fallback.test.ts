import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { getPaymentsByMonth, upsertPayment } from '../../server/services/payments.service'
import { listLatestReceiptsByPaymentIds } from '../../server/services/receipts.service'
import { getFinancialReport } from '../../server/services/reports.service'
import { createStudent, getStudentDetail, listStudents, updateStudent } from '../../server/services/students.service'
import { getAdminSummary } from '../../server/services/summary.service'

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
    | 'payments'
    | 'receipts'
    | 'announcements'
    | 'school_settings'

interface FallbackDb {
  app_users: Array<Record<string, any>>
  classes: Array<Record<string, any>>
  students: Array<Record<string, any>>
  payments: Array<Record<string, any>>
  receipts: Array<Record<string, any>>
  announcements: Array<Record<string, any>>
  school_settings: Array<Record<string, any>>
}

function createPre0005Supabase(seed: Partial<FallbackDb> = {}) {
  const receiptInChunks: unknown[][] = []
  const db: FallbackDb = {
    app_users: seed.app_users ? [...seed.app_users] : [],
    classes: seed.classes ? [...seed.classes] : [],
    students: seed.students ? [...seed.students] : [],
    payments: seed.payments ? [...seed.payments] : [],
    receipts: seed.receipts ? [...seed.receipts] : [],
    announcements: seed.announcements ? [...seed.announcements] : [],
    school_settings: seed.school_settings
      ? [...seed.school_settings]
      : [{
          id: 'default',
          school_name: 'Village Math Center',
          teacher_name: 'Teacher Dara',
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
        }],
  }

  const pickFields = (row: Record<string, any>, selectExpr?: string) => {
    const out: Record<string, any> = { ...row }
    if (/app_users(?:![\w-]+)?\(/.test(selectExpr || '') && 'app_user_id' in row) {
      const linked = db.app_users.find(u => u.id === row.app_user_id) ?? null
      out.app_users = linked
        ? { id: linked.id, name: linked.name, username: linked.username, status: linked.status }
        : null
    }
    return out
  }

  const missingColumnError = (table: string, col: string) => ({
    code: '42703',
    message: `column ${table}.${col} does not exist`,
  })

  class Pre0005QueryBuilder {
    private table: TableName
    private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
    private payload: any = null
    private selectExpr?: string
    private headOnly = false
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private orders: Array<{ col: string, ascending: boolean }> = []
    private maxRows: number | null = null
    private singleMode: 'none' | 'single' | 'maybeSingle' = 'none'

    constructor(table: TableName) {
      this.table = table
    }

    select(expr?: string, opts?: { count?: 'exact', head?: boolean }) {
      this.selectExpr = expr
      this.headOnly = Boolean(opts?.head)
      return this
    }

    insert(rows: Record<string, any> | Array<Record<string, any>>) {
      this.op = 'insert'
      this.payload = Array.isArray(rows) ? rows : [rows]
      return this
    }

    update(fields: Record<string, any>) {
      this.op = 'update'
      this.payload = fields
      return this
    }

    upsert(row: Record<string, any>) {
      this.op = 'upsert'
      this.payload = row
      return this
    }

    delete() {
      this.op = 'delete'
      return this
    }

    eq(col: string, val: unknown) {
      this.filters.push(row => row[col] === val)
      return this
    }

    in(col: string, vals: unknown[]) {
      if (this.table === 'receipts' && col === 'payment_id') {
        receiptInChunks.push([...vals])
      }
      const set = new Set(vals)
      this.filters.push(row => set.has(row[col]))
      return this
    }

    order(col: string, opts: { ascending?: boolean } = {}) {
      this.orders.push({ col, ascending: opts.ascending ?? true })
      return this
    }

    limit(n: number) {
      this.maxRows = n
      return this
    }

    single() {
      this.singleMode = 'single'
      return this.execute()
    }

    maybeSingle() {
      this.singleMode = 'maybeSingle'
      return this.execute()
    }

    then<TResult1 = any, TResult2 = never>(
      onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return this.execute().then(onfulfilled, onrejected)
    }

    private checkMissing0005Schema() {
      const expr = this.selectExpr || ''
      if (this.table === 'students') {
        if (/\bclass_id\b/.test(expr))
          return missingColumnError('students', 'class_id')
        if (this.op === 'insert') {
          const items = this.payload as Array<Record<string, any>>
          if (items.some(i => 'class_id' in i))
            return missingColumnError('students', 'class_id')
        }
        if (this.op === 'update' && this.payload && 'class_id' in this.payload)
          return missingColumnError('students', 'class_id')
      }
      if (this.table === 'classes' && /\bgrade\b/.test(expr))
        return missingColumnError('classes', 'grade')
      return null
    }

    private execute(): Promise<{ data: any, count: number | null, error: any }> {
      const schemaErr = this.checkMissing0005Schema()
      if (schemaErr) {
        return Promise.resolve({ data: null, count: null, error: schemaErr })
      }

      const rows = db[this.table]
      const matches = (row: Record<string, any>) => this.filters.every(fn => fn(row))
      const now = new Date().toISOString()

      if (this.op === 'insert') {
        const inserted = (this.payload as Array<Record<string, any>>).map((item) => {
          const rec: Record<string, any> = {
            id: item.id ?? crypto.randomUUID(),
            created_at: item.created_at ?? now,
            updated_at: item.updated_at ?? now,
            ...item,
          }
          rows.push(rec)
          return pickFields(rec, this.selectExpr)
        })
        if (this.singleMode !== 'none')
          return Promise.resolve({ data: inserted[0] ?? null, count: null, error: null })
        return Promise.resolve({ data: inserted, count: inserted.length, error: null })
      }

      if (this.op === 'upsert') {
        const item = this.payload as Record<string, any>
        const idx = this.table === 'payments'
          ? rows.findIndex(r => r.student_id === item.student_id && r.period === item.period)
          : rows.findIndex(r => r.id === item.id)

        let saved: Record<string, any>
        if (idx >= 0) {
          saved = { ...rows[idx], ...item, updated_at: now }
          rows[idx] = saved
        }
        else {
          saved = { id: item.id ?? crypto.randomUUID(), created_at: now, ...item, updated_at: now }
          rows.push(saved)
        }
        const picked = pickFields(saved, this.selectExpr)
        return Promise.resolve({
          data: this.singleMode !== 'none' ? picked : [picked],
          count: 1,
          error: null,
        })
      }

      if (this.op === 'update') {
        const updated: Array<Record<string, any>> = []
        for (let i = 0; i < rows.length; i++) {
          if (matches(rows[i]!)) {
            rows[i] = { ...rows[i], ...this.payload }
            updated.push(pickFields(rows[i]!, this.selectExpr))
          }
        }
        if (this.singleMode !== 'none')
          return Promise.resolve({ data: updated[0] ?? null, count: updated.length, error: null })
        return Promise.resolve({ data: updated, count: updated.length, error: null })
      }

      let selected = rows.filter(matches).map(r => pickFields(r, this.selectExpr))
      for (const ord of [...this.orders].reverse()) {
        selected.sort((a, b) => {
          const av = a[ord.col] ?? ''
          const bv = b[ord.col] ?? ''
          if (av < bv)
            return ord.ascending ? -1 : 1
          if (av > bv)
            return ord.ascending ? 1 : -1
          return 0
        })
      }
      if (this.maxRows !== null)
        selected = selected.slice(0, this.maxRows)

      if (this.headOnly)
        return Promise.resolve({ data: null, count: selected.length, error: null })
      if (this.singleMode === 'maybeSingle' || this.singleMode === 'single')
        return Promise.resolve({ data: selected[0] ?? null, count: null, error: null })

      return Promise.resolve({ data: selected, count: selected.length, error: null })
    }
  }

  const client = {
    from: (table: TableName) => new Pre0005QueryBuilder(table),
    storage: {
      from: () => ({
        createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://signed.local/${path}` }, error: null }),
      }),
    },
  } as unknown as SupabaseClient

  return { client, db, receiptInChunks }
}

describe('schema fallback when 0005 (students.class_id / classes.grade) is missing while 0006/0007/0009 exist', () => {
  const studentId = '11111111-1111-4111-8111-111111111111'
  const classId = '22222222-2222-4222-8222-222222222222'
  const paymentId = '33333333-3333-4333-8333-333333333333'
  const receiptId = '44444444-4444-4444-8444-444444444444'
  const todayIso = new Date().toISOString().slice(0, 10)
  const currentMonth = todayIso.slice(0, 7)

  function seedBase() {
    return {
      classes: [{
        id: classId,
        subject: 'Mathematics',
        teacher_name: 'Teacher Dara',
        schedule_time: 'Mon-Wed 17:00-18:30',
        price: 25,
        currency: 'USD',
        description: null,
        active: true,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      }],
      students: [{
        id: studentId,
        student_code: 'STU-2026-0001',
        full_name: 'Sokha Chan',
        gender: 'female',
        contact: '012345678',
        parent_phone: '012999888',
        address: 'Takeo',
        enrollment_date: `${currentMonth}-02`,
        study_time: 'Evening',
        custom_fee_override: 30,
        discount_amount: 5,
        is_free_tuition: false,
        notes: 'Sibling discount',
        active: true,
        app_user_id: null,
        created_at: `${currentMonth}-02T00:00:00.000Z`,
      }],
      payments: [{
        id: paymentId,
        student_id: studentId,
        period: `${currentMonth}-01`,
        base_amount: 30,
        discount_amount: 5,
        adjustment_amount: 0,
        amount: 25,
        paid_amount: 25,
        currency: 'USD',
        status: 'paid',
        due_date: `${currentMonth}-05`,
        payment_method: 'khqr',
        reference_no: 'KHQR-101',
        paid_at: `${todayIso}T09:00:00.000Z`,
        note: null,
      }],
      receipts: [{
        id: receiptId,
        receipt_number: `RCP-${currentMonth.replace('-', '')}-0001`,
        payment_id: paymentId,
        student_id: studentId,
        student_name_snapshot: 'Sokha Chan',
        student_code_snapshot: 'STU-2026-0001',
        class_name_snapshot: null,
        period: `${currentMonth}-01`,
        amount_paid: 25,
        remaining_balance: 0,
        currency: 'USD',
        payment_method: 'khqr',
        payment_date: `${todayIso}T09:00:00.000Z`,
        school_name_snapshot: 'Village Math Center',
        issued_by_name: 'Teacher Dara',
        note: null,
        created_at: `${todayIso}T09:00:00.000Z`,
      }],
    }
  }

  it('getFinancialReport returns student names, studentCode, payments, and receipts without throwing 500', async () => {
    const { client } = createPre0005Supabase(seedBase())

    const report = await getFinancialReport(client, {
      from: `${currentMonth.slice(0, 4)}-01-01`,
      to: todayIso,
    })

    expect(report.filteredRevenue).toBe(25)
    expect(report.dailyRevenue).toBe(25)
    expect(report.payments).toHaveLength(1)
    expect(report.payments[0]).toMatchObject({
      paymentId,
      studentName: 'Sokha Chan',
      studentCode: 'STU-2026-0001',
      paidAmount: 25,
      receiptId,
      receiptNumber: `RCP-${currentMonth.replace('-', '')}-0001`,
    })
  })

  it('getAdminSummary returns accurate student counts, studentCode, and recent payments', async () => {
    const { client } = createPre0005Supabase(seedBase())

    const summary = await getAdminSummary(client)

    expect(summary.totalStudents).toBe(1)
    expect(summary.newRegistrationsThisMonth).toBe(1)
    expect(summary.monthlyTotalPaid).toBe(25)
    expect(summary.recentPayments).toHaveLength(1)
    expect(summary.recentPayments[0]).toMatchObject({
      paymentId,
      fullName: 'Sokha Chan',
      studentCode: 'STU-2026-0001',
      receiptId,
    })
  })

  it('students service preserves 0006 fields without class_id and returns clear 400 when assigning class_id', async () => {
    const { client } = createPre0005Supabase(seedBase())

    const list = await listStudents(client)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      student_code: 'STU-2026-0001',
      custom_fee_override: 30,
      discount_amount: 5,
      effectiveMonthlyFee: 25,
      class_id: null,
    })

    const detail = await getStudentDetail(client, studentId)
    expect(detail.student.student_code).toBe('STU-2026-0001')
    expect(detail.student.custom_fee_override).toBe(30)

    const created = await createStudent(client, {
      full_name: 'Dara Pisey',
      contact: '011223344',
      discount_amount: 2,
      is_free_tuition: false,
      custom_fee_override: 20,
    })
    expect(created).toMatchObject({
      full_name: 'Dara Pisey',
      student_code: 'STU-2026-0002',
      custom_fee_override: 20,
      discount_amount: 2,
      class_id: null,
    })

    const updated = await updateStudent(client, studentId, {
      discount_amount: 10,
      notes: 'Updated discount',
    })
    expect(updated).toMatchObject({
      id: studentId,
      student_code: 'STU-2026-0001',
      discount_amount: 10,
      notes: 'Updated discount',
      class_id: null,
    })

    await expect(createStudent(client, {
      full_name: 'Blocked Assign',
      class_id: classId,
      discount_amount: 0,
      is_free_tuition: false,
    })).rejects.toThrow(/0005_class_grade_and_student_class\.sql/)

    await expect(updateStudent(client, studentId, {
      class_id: classId,
    })).rejects.toThrow(/0005_class_grade_and_student_class\.sql/)
  })

  it('payments service preserves 0006 billing fields and snapshots real student info on receipts', async () => {
    const { client } = createPre0005Supabase({
      ...seedBase(),
      payments: [],
      receipts: [],
    })

    const monthData = await getPaymentsByMonth(client, currentMonth)
    expect(monthData.items).toHaveLength(1)
    expect(monthData.items[0]).toMatchObject({
      studentCode: 'STU-2026-0001',
      baseAmount: 30,
      discountAmount: 5,
      amount: 25,
    })

    const saved = await upsertPayment(
      client,
      {
        studentId,
        month: currentMonth,
        amount: 25,
        paidAmount: 25,
        paymentMethod: 'cash',
        currency: 'USD',
      },
      { issuedByName: 'Teacher Dara' },
    )

    expect(saved.receipt).toMatchObject({
      student_name_snapshot: 'Sokha Chan',
      student_code_snapshot: 'STU-2026-0001',
      amount_paid: 25,
    })
  })

  it('listLatestReceiptsByPaymentIds chunks >100 payment IDs across queries', async () => {
    const ids = Array.from({ length: 205 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    const { client, receiptInChunks } = createPre0005Supabase({
      receipts: [{
        id: receiptId,
        receipt_number: 'RCP-202612-0009',
        payment_id: ids[204]!,
        student_id: studentId,
        student_name_snapshot: 'Sokha Chan',
        student_code_snapshot: 'STU-2026-0001',
        class_name_snapshot: null,
        period: '2026-12-01',
        amount_paid: 25,
        remaining_balance: 0,
        currency: 'USD',
        payment_method: 'cash',
        payment_date: '2026-12-13T09:00:00.000Z',
        school_name_snapshot: 'Village Math Center',
        issued_by_name: 'Teacher Dara',
        note: null,
        created_at: '2026-12-13T09:00:00.000Z',
      }],
    })

    const map = await listLatestReceiptsByPaymentIds(client, [...ids, ids[0]!])
    expect(receiptInChunks.map(c => c.length)).toEqual([100, 100, 5])
    expect(map.get(ids[204]!)?.receipt_number).toBe('RCP-202612-0009')
  })
})
