import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { createAnnouncement, listAnnouncements } from '../server/services/announcements.service'
import { listApprovals, updateApproval } from '../server/services/approvals.service'
import { getAttendanceByDate, getAttendanceReport, saveAttendance } from '../server/services/attendance.service'
import { createClass, listClasses, updateClass } from '../server/services/classes.service'
import { createDocumentDownloadUrl, listDocuments, uploadDocument } from '../server/services/documents.service'
import { generateMonthlyInvoices, getPaymentsByMonth, upsertPayment } from '../server/services/payments.service'
import { getReceiptById } from '../server/services/receipts.service'
import { getFinancialReport } from '../server/services/reports.service'
import { exportFullBackup, getSchoolSettings, updateSchoolSettings } from '../server/services/settings.service'
import { getStudentPortalMe } from '../server/services/studentPortal.service'
import { createStudent, deleteStudent, getStudentClassIdsForUser, getStudentDetail, listStudents, updateStudent } from '../server/services/students.service'
import { getAdminSummary } from '../server/services/summary.service'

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
    | 'documents'
    | 'announcements'
    | 'payments'
    | 'receipts'
    | 'class_sessions'
    | 'attendance'
    | 'class_schedule'
    | 'school_settings'

interface MemoryDb {
  app_users: Array<Record<string, any>>
  classes: Array<Record<string, any>>
  students: Array<Record<string, any>>
  documents: Array<Record<string, any>>
  announcements: Array<Record<string, any>>
  payments: Array<Record<string, any>>
  receipts: Array<Record<string, any>>
  class_sessions: Array<Record<string, any>>
  attendance: Array<Record<string, any>>
  class_schedule: Array<Record<string, any>>
  school_settings: Array<Record<string, any>>
}

function createMemorySupabase(seed: Partial<MemoryDb> = {}): SupabaseClient {
  const db: MemoryDb = {
    app_users: seed.app_users ? [...seed.app_users] : [],
    classes: seed.classes ? [...seed.classes] : [],
    students: seed.students ? [...seed.students] : [],
    documents: seed.documents ? [...seed.documents] : [],
    announcements: seed.announcements ? [...seed.announcements] : [],
    payments: seed.payments ? [...seed.payments] : [],
    receipts: seed.receipts ? [...seed.receipts] : [],
    class_sessions: seed.class_sessions ? [...seed.class_sessions] : [],
    attendance: seed.attendance ? [...seed.attendance] : [],
    class_schedule: seed.class_schedule ? [...seed.class_schedule] : [],
    school_settings: seed.school_settings
      ? [...seed.school_settings]
      : [{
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
        }],
  }

  const pickFields = (row: Record<string, any>, selectExpr?: string) => {
    const out: Record<string, any> = { ...row }
    if (selectExpr?.includes('app_users(') && 'app_user_id' in row) {
      const linked = db.app_users.find(u => u.id === row.app_user_id) ?? null
      out.app_users = linked
        ? { id: linked.id, name: linked.name, username: linked.username, status: linked.status }
        : null
    }
    return out
  }

  class QueryBuilder implements PromiseLike<{ data: any, count: number | null, error: null }> {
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

    upsert(row: Record<string, any>, _opts?: { onConflict?: string }) {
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

    neq(col: string, val: unknown) {
      this.filters.push(row => row[col] !== val)
      return this
    }

    gte(col: string, val: string | number) {
      this.filters.push(row => row[col] !== null && row[col] !== undefined && row[col] >= val)
      return this
    }

    lte(col: string, val: string | number) {
      this.filters.push(row => row[col] !== null && row[col] !== undefined && row[col] <= val)
      return this
    }

    in(col: string, vals: unknown[]) {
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

    then<TResult1 = { data: any, count: number | null, error: null }, TResult2 = never>(
      onfulfilled?: ((value: { data: any, count: number | null, error: null }) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return this.execute().then(onfulfilled, onrejected)
    }

    private execute(): Promise<{ data: any, count: number | null, error: null }> {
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
        if (this.singleMode !== 'none') {
          return Promise.resolve({ data: inserted[0] ?? null, count: null, error: null })
        }
        return Promise.resolve({ data: inserted, count: inserted.length, error: null })
      }

      if (this.op === 'upsert') {
        const items = Array.isArray(this.payload) ? this.payload : [this.payload as Record<string, any>]
        const savedList: Array<Record<string, any>> = []
        for (const item of items) {
          let existingIdx = -1
          if (this.table === 'payments') {
            existingIdx = rows.findIndex(r => r.student_id === item.student_id && r.period === item.period)
          }
          else if (this.table === 'attendance') {
            existingIdx = rows.findIndex(r => r.session_id === item.session_id && r.student_id === item.student_id)
          }
          else if (this.table === 'school_settings') {
            existingIdx = rows.findIndex(r => r.id === (item.id ?? 'default'))
          }

          let saved: Record<string, any>
          if (existingIdx >= 0) {
            rows[existingIdx] = { ...rows[existingIdx], ...item, updated_at: now }
            saved = rows[existingIdx]
          }
          else {
            saved = { id: item.id ?? crypto.randomUUID(), created_at: now, ...item }
            rows.push(saved)
          }
          savedList.push(pickFields(saved, this.selectExpr))
        }
        return Promise.resolve({
          data: this.singleMode !== 'none' ? (savedList[0] ?? null) : savedList,
          count: savedList.length,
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
        if (this.singleMode !== 'none') {
          return Promise.resolve({ data: updated[0] ?? null, count: updated.length, error: null })
        }
        return Promise.resolve({ data: updated, count: updated.length, error: null })
      }

      if (this.op === 'delete') {
        const kept: Array<Record<string, any>> = []
        const removed: Array<Record<string, any>> = []
        for (const r of rows) {
          if (matches(r))
            removed.push(pickFields(r, this.selectExpr))
          else
            kept.push(r)
        }
        db[this.table] = kept
        return Promise.resolve({ data: removed, count: removed.length, error: null })
      }

      let matched = rows.filter(matches).map(r => pickFields(r, this.selectExpr))
      for (let i = this.orders.length - 1; i >= 0; i--) {
        const ord = this.orders[i]!
        matched.sort((a, b) => {
          const av = a[ord.col]
          const bv = b[ord.col]
          if (av === bv)
            return 0
          if (av === null || av === undefined)
            return 1
          if (bv === null || bv === undefined)
            return -1
          if (typeof av === 'boolean' && typeof bv === 'boolean')
            return ord.ascending ? Number(av) - Number(bv) : Number(bv) - Number(av)
          return ord.ascending
            ? String(av).localeCompare(String(bv))
            : String(bv).localeCompare(String(av))
        })
      }

      const totalCount = matched.length
      if (this.maxRows !== null) {
        matched = matched.slice(0, this.maxRows)
      }

      if (this.headOnly) {
        return Promise.resolve({ data: null, count: totalCount, error: null })
      }
      if (this.singleMode !== 'none') {
        return Promise.resolve({ data: matched[0] ?? null, count: totalCount, error: null })
      }
      return Promise.resolve({ data: matched, count: totalCount, error: null })
    }
  }

  return {
    from: (table: TableName) => new QueryBuilder(table),
    storage: {
      from: (_bucket: string) => ({
        upload: async () => ({ data: {}, error: null }),
        remove: async () => ({ data: [], error: null }),
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://storage.local/signed/${encodeURIComponent(path)}` },
          error: null,
        }),
      }),
    },
  } as unknown as SupabaseClient
}

describe('teacher multi-class part-time workflow (E2E)', () => {
  it('manages Chemistry & Mathematic classes, class-assigned approvals, scoped docs & announcements, auto-priced payments, and removals', async () => {
    const teacherId = crypto.randomUUID()
    const studentUserA = crypto.randomUUID()
    const studentUserB = crypto.randomUUID()
    const currentMonth = new Date().toISOString().slice(0, 7)

    const supabase = createMemorySupabase({
      app_users: [
        {
          id: teacherId,
          telegram_id: 1481815475,
          name: 'Sros Songha',
          username: 'srossangha',
          photo_url: null,
          role: 'admin',
          status: 'approved',
          created_at: '2026-12-01T00:00:00Z',
          last_login_at: '2026-12-06T00:00:00Z',
          approved_at: '2026-12-01T00:00:00Z',
        },
        {
          id: studentUserA,
          telegram_id: 8488282271,
          name: 'Asuna',
          username: 'asuna_chem',
          photo_url: null,
          role: 'student',
          status: 'pending',
          created_at: '2026-12-06T01:00:00Z',
          last_login_at: '2026-12-06T01:00:00Z',
          approved_at: null,
        },
        {
          id: studentUserB,
          telegram_id: 5506220846,
          name: 'Dara Math',
          username: 'dara_math',
          photo_url: null,
          role: 'student',
          status: 'pending',
          created_at: '2026-12-06T02:00:00Z',
          last_login_at: '2026-12-06T02:00:00Z',
          approved_at: null,
        },
      ],
    })

    // 1. Teacher creates multiple classes across Chemistry and Mathematic + grades
    const chem12 = await createClass(supabase, {
      subject: 'Chemistry',
      grade: 'Grade 12',
      teacher_name: 'Chan Vesna',
      schedule_time: 'Mon–Fri · 4:00 PM – 5:00 PM',
      price: 12.5,
      currency: 'USD',
      description: 'BacII Chemistry prep',
      active: true,
    })
    const math12 = await createClass(supabase, {
      subject: 'Mathematic',
      grade: 'Grade 12',
      teacher_name: 'Sros Songha',
      schedule_time: 'Mon, Wed, Fri · 6:00 PM – 7:30 PM',
      price: 20,
      currency: 'USD',
      description: 'BacII Mathematic prep',
      active: true,
    })
    const math10 = await createClass(supabase, {
      subject: 'Mathematic',
      grade: 'Grade 10',
      teacher_name: 'Sokha',
      schedule_time: 'Sat & Sun · 8:00 AM – 10:00 AM',
      price: 15,
      currency: 'USD',
      description: null,
      active: true,
    })

    const allAdminClasses = await listClasses(supabase)
    expect(allAdminClasses).toHaveLength(3)
    expect(allAdminClasses.map(c => `${c.subject} · ${c.grade}`)).toContain('Chemistry · Grade 12')
    expect(allAdminClasses.map(c => `${c.subject} · ${c.grade}`)).toContain('Mathematic · Grade 12')

    // 2. Teacher sees 2 pending requests and approves them directly into their specific classes
    const initialApprovals = await listApprovals(supabase, teacherId)
    expect(initialApprovals.users.filter(u => u.status === 'pending')).toHaveLength(2)

    await updateApproval(supabase, teacherId, studentUserA, {
      status: 'approved',
      role: 'student',
      createStudent: {
        full_name: 'Asuna Chem12',
        contact: '092828882',
        class_id: chem12.id,
      },
    })
    await updateApproval(supabase, teacherId, studentUserB, {
      status: 'approved',
      role: 'student',
      createStudent: {
        full_name: 'Dara Math12',
        contact: '@dara_math',
        class_id: math12.id,
      },
    })

    const afterApprovals = await listApprovals(supabase, teacherId)
    expect(afterApprovals.users.filter(u => u.status === 'pending')).toHaveLength(0)

    const studentRoster = await listStudents(supabase)
    expect(studentRoster).toHaveLength(2)
    const stA = studentRoster.find(s => s.full_name === 'Asuna Chem12')!
    const stB = studentRoster.find(s => s.full_name === 'Dara Math12')!
    expect(stA.classInfo?.subject).toBe('Chemistry')
    expect(stA.classInfo?.grade).toBe('Grade 12')
    expect(stB.classInfo?.subject).toBe('Mathematic')

    // 3. Teacher uploads class-specific handouts + one General handout
    const chemDoc = await uploadDocument(supabase, {
      filename: 'chem12-organic.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([1, 2, 3]),
      title: 'Organic Chemistry Notes',
      description: 'Grade 12 chapter 1',
      category: 'notes',
      classId: chem12.id,
      uploadedBy: teacherId,
    })
    const mathDoc = await uploadDocument(supabase, {
      filename: 'math12-calculus.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([4, 5, 6]),
      title: 'Calculus Integrals HW',
      description: 'Grade 12 exercises',
      category: 'homework',
      classId: math12.id,
      uploadedBy: teacherId,
    })
    const sharedDoc = await uploadDocument(supabase, {
      filename: 'school-rules.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([7, 8, 9]),
      title: 'Part-Time Center Rules',
      description: null,
      category: 'general',
      classId: null,
      uploadedBy: teacherId,
    })

    // Teacher posts a Chemistry-only announcement, Math-only announcement, and General announcement
    await createAnnouncement(supabase, teacherId, {
      title: 'Chemistry Quiz Tomorrow',
      body: 'Bring lab notebook.',
      category: 'exam',
      class_id: chem12.id,
      pinned: true,
      published: true,
    })
    await createAnnouncement(supabase, teacherId, {
      title: 'Math Worksheet Due Friday',
      body: 'Complete exercises 1-10.',
      category: 'homework',
      class_id: math12.id,
      pinned: false,
      published: true,
    })
    await createAnnouncement(supabase, teacherId, {
      title: 'Holiday Notice',
      body: 'School closed Monday.',
      category: 'general',
      class_id: null,
      pinned: false,
      published: true,
    })

    // 4. Verify Student A (Chemistry Grade 12) ONLY gets Chemistry Grade 12 class/docs/announcements + General
    const stAClassIds = await getStudentClassIdsForUser(supabase, studentUserA)
    expect(stAClassIds).toEqual([chem12.id])

    const stAClasses = await listClasses(supabase, { activeOnly: true, allowedClassIds: stAClassIds })
    expect(stAClasses.map(c => c.id)).toEqual([chem12.id])

    const stADocs = await listDocuments(supabase, { allowedClassIds: stAClassIds })
    expect(stADocs.map(d => d.id)).toEqual(expect.arrayContaining([chemDoc.id, sharedDoc.id]))
    expect(stADocs.map(d => d.id)).not.toContain(mathDoc.id)

    const stAAnnouncements = await listAnnouncements(supabase, { includeDrafts: false, allowedClassIds: stAClassIds })
    expect(stAAnnouncements.map(a => a.title)).toEqual(['Chemistry Quiz Tomorrow', 'Holiday Notice'])

    // Student A can download their Chemistry doc and General doc, but is blocked (403) from Math doc
    await expect(createDocumentDownloadUrl(supabase, chemDoc.id, { allowedClassIds: stAClassIds })).resolves.toMatchObject({ title: 'Organic Chemistry Notes' })
    await expect(createDocumentDownloadUrl(supabase, sharedDoc.id, { allowedClassIds: stAClassIds })).resolves.toMatchObject({ title: 'Part-Time Center Rules' })
    await expect(createDocumentDownloadUrl(supabase, mathDoc.id, { allowedClassIds: stAClassIds })).rejects.toMatchObject({ statusCode: 403 })

    // 5. Verify Payments auto-calculate fee from each student's Class price ($12.50 + $20 = $32.50)
    const initialPayments = await getPaymentsByMonth(supabase, currentMonth)
    expect(initialPayments.items).toHaveLength(2)
    expect(initialPayments.monthlyTotalExpected).toBe(32.5)
    expect(initialPayments.monthlyTotalRemaining).toBe(32.5)
    expect(initialPayments.unpaidCount).toBe(2)

    const payItemA = initialPayments.items.find(i => i.studentId === stA.id)!
    const payItemB = initialPayments.items.find(i => i.studentId === stB.id)!
    expect(payItemA.amount).toBe(12.5)
    expect(payItemA.classInfo?.grade).toBe('Grade 12')
    expect(payItemB.amount).toBe(20)

    // Partial pay $5 for Student A, full pay $20 for Student B
    await upsertPayment(supabase, {
      studentId: stA.id,
      month: currentMonth,
      amount: 12.5,
      paidAmount: 5,
      currency: 'USD',
      note: 'Paid deposit',
    })
    await upsertPayment(supabase, {
      studentId: stB.id,
      month: currentMonth,
      amount: 20,
      paidAmount: 20,
      currency: 'USD',
      status: 'paid',
    })

    const summary = await getAdminSummary(supabase)
    expect(summary.totalActiveStudents).toBe(2)
    expect(summary.monthlyTotalPaid).toBe(25)
    expect(summary.monthlyTotalRemaining).toBe(7.5)
    expect(summary.paidCount).toBe(1)
    expect(summary.partialCount).toBe(1)
    expect(summary.alertCount).toBe(1)
    expect(summary.unpaidAlerts[0]?.fullName).toBe('Asuna Chem12')
    expect(summary.unpaidAlerts[0]?.classInfo?.subject).toBe('Chemistry')

    // 6. Move Student A to Mathematic Grade 10 and verify their portal scope switches immediately
    await updateStudent(supabase, stA.id, { class_id: math10.id })
    const movedClassIds = await getStudentClassIdsForUser(supabase, studentUserA)
    expect(movedClassIds).toEqual([math10.id])
    const movedClasses = await listClasses(supabase, { activeOnly: true, allowedClassIds: movedClassIds })
    expect(movedClasses.map(c => c.id)).toEqual([math10.id])

    // 7. Teacher removes Student B from active billing (deactivate) then deletes Student A permanently + Telegram user
    await updateStudent(supabase, stB.id, { active: false })
    const afterDeactivatePayments = await getPaymentsByMonth(supabase, currentMonth)
    expect(afterDeactivatePayments.items.map(i => i.studentId)).toEqual([stA.id])

    const deleteRes = await deleteStudent(supabase, stA.id, { deleteLinkedUser: true, currentUserId: teacherId })
    expect(deleteRes.deletedUserId).toBe(studentUserA)
    const afterDeletePayments = await getPaymentsByMonth(supabase, currentMonth)
    expect(afterDeletePayments.items).toHaveLength(0)
  })

  it('handles invoice generation, class price isolation, receipts, attendance, reports, student portal, and settings backup', async () => {
    const teacherId = crypto.randomUUID()
    const studentUserA = crypto.randomUUID()
    const studentUserB = crypto.randomUUID()
    const currentMonth = new Date().toISOString().slice(0, 7)
    const todayIso = new Date().toISOString().slice(0, 10)

    const supabase = createMemorySupabase({
      app_users: [
        {
          id: teacherId,
          telegram_id: 1481815475,
          name: 'Teacher Sros',
          username: 'srossangha',
          photo_url: null,
          role: 'admin',
          status: 'approved',
          created_at: '2026-12-01T00:00:00Z',
        },
        {
          id: studentUserA,
          telegram_id: 8488282271,
          name: 'Dara',
          username: 'dara_stu',
          photo_url: null,
          role: 'student',
          status: 'approved',
          created_at: '2026-12-01T00:00:00Z',
        },
        {
          id: studentUserB,
          telegram_id: 5506220846,
          name: 'Nita',
          username: 'nita_stu',
          photo_url: null,
          role: 'student',
          status: 'approved',
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
    })

    // Configure school settings
    const updatedSettings = await updateSchoolSettings(supabase, {
      school_name: 'Sros Academy',
      teacher_name: 'Teacher Sros',
      default_currency: 'USD',
      exchange_rate_khr: 4100,
      default_language: 'km',
      default_due_day: 28,
      payment_methods: ['cash', 'khqr'],
      academic_year: '2026-2027',
    })
    expect(updatedSettings.school_name).toBe('Sros Academy')
    expect((await getSchoolSettings(supabase)).default_language).toBe('km')

    const cls = await createClass(supabase, {
      subject: 'Chemistry',
      grade: 'Grade 12',
      teacher_name: 'Teacher Sros',
      schedule_time: 'Mon, Wed 4:00 PM - 5:30 PM',
      price: 80,
      currency: 'USD',
      description: null,
      active: true,
    })

    // Create 3 students: custom override + discount, free waiver, and standard
    const stuA = await createStudent(supabase, {
      full_name: 'Dara Chan',
      class_id: cls.id,
      custom_fee_override: 60,
      discount_amount: 10,
      is_free_tuition: false,
      enrollment_date: todayIso,
    })
    await updateStudent(supabase, stuA.id, { app_user_id: studentUserA })

    const stuB = await createStudent(supabase, {
      full_name: 'Nita Free',
      class_id: cls.id,
      is_free_tuition: true,
      enrollment_date: todayIso,
    })
    await updateStudent(supabase, stuB.id, { app_user_id: studentUserB })

    const stuC = await createStudent(supabase, {
      full_name: 'Kosal Standard',
      class_id: cls.id,
      enrollment_date: todayIso,
    })

    expect(stuA.student_code).toMatch(/^STU-\d{4}-0001$/)
    expect(stuB.student_code).toMatch(/^STU-\d{4}-0002$/)

    // Generate monthly invoices (no duplicates on second run)
    const gen1 = await generateMonthlyInvoices(supabase, currentMonth, { recordedById: teacherId })
    expect(gen1.createdCount).toBe(3)
    expect(gen1.skippedCount).toBe(0)

    const gen2 = await generateMonthlyInvoices(supabase, currentMonth, { recordedById: teacherId })
    expect(gen2.createdCount).toBe(0)
    expect(gen2.skippedCount).toBe(3)

    const monthPayments = await getPaymentsByMonth(supabase, currentMonth)
    const itemA = monthPayments.items.find(i => i.studentId === stuA.id)!
    const itemB = monthPayments.items.find(i => i.studentId === stuB.id)!
    const itemC = monthPayments.items.find(i => i.studentId === stuC.id)!
    expect(itemA.amount).toBe(50) // 60 override - 10 discount
    expect(itemB.status).toBe('waived')
    expect(itemB.amount).toBe(0)
    expect(itemC.amount).toBe(80)

    // Changing class price later must NEVER mutate existing snapshotted payments!
    await updateClass(supabase, cls.id, { price: 120 })
    const afterPriceChange = await getPaymentsByMonth(supabase, currentMonth)
    expect(afterPriceChange.items.find(i => i.studentId === stuA.id)?.amount).toBe(50)
    expect(afterPriceChange.items.find(i => i.studentId === stuC.id)?.amount).toBe(80)

    // Record partial payment for stuA and verify automatic receipt generation + student scoping
    const paidRes = await upsertPayment(supabase, {
      studentId: stuA.id,
      month: currentMonth,
      baseAmount: 60,
      discountAmount: 10,
      adjustmentAmount: 0,
      amount: 50,
      paidAmount: 30,
      currency: 'USD',
      paymentMethod: 'khqr',
      referenceNo: 'KHQR-123',
      note: 'First installment',
    }, { recordedById: teacherId, issuedByName: 'Teacher Sros' })

    expect(paidRes.receipt).toBeTruthy()
    expect(paidRes.receipt?.receipt_number).toMatch(/^RCP-\d{6}-0001$/)
    expect(paidRes.receipt?.amount_paid).toBe(30)
    expect(paidRes.receipt?.remaining_balance).toBe(20)
    expect(paidRes.receipt?.school_name_snapshot).toBe('Sros Academy')

    // Student A can view their own receipt; Student B gets 403
    const ownReceipt = await getReceiptById(supabase, paidRes.receipt!.id, { studentAppUserId: studentUserA })
    expect(ownReceipt.id).toBe(paidRes.receipt!.id)
    await expect(
      getReceiptById(supabase, paidRes.receipt!.id, { studentAppUserId: studentUserB }),
    ).rejects.toMatchObject({ statusCode: 403 })

    // Attendance save & monthly report
    const attSaved = await saveAttendance(supabase, {
      date: todayIso,
      classId: cls.id,
      records: [
        { studentId: stuA.id, status: 'present', note: 'On time' },
        { studentId: stuB.id, status: 'late', note: '5m late' },
        { studentId: stuC.id, status: 'absent', note: null },
      ],
    }, teacherId)
    expect(attSaved.summary.present).toBe(1)
    expect(attSaved.summary.late).toBe(1)
    expect(attSaved.summary.absent).toBe(1)

    const attDay = await getAttendanceByDate(supabase, todayIso, cls.id)
    expect(attDay.entries).toHaveLength(3)

    const attReport = await getAttendanceReport(supabase, currentMonth, cls.id)
    expect(attReport.calendarDays).toHaveLength(1)
    expect(attReport.students.find(s => s.studentId === stuA.id)?.rate).toBe(100)
    expect(attReport.students.find(s => s.studentId === stuC.id)?.rate).toBe(0)

    // Student detail includes receipt & attendance
    const stuADetail = await getStudentDetail(supabase, stuA.id)
    expect(stuADetail.receipts).toHaveLength(1)
    expect(stuADetail.attendance.summary.present).toBe(1)

    // Financial report & Admin summary
    const report = await getFinancialReport(supabase, {
      from: `${currentMonth}-01`,
      to: todayIso,
    })
    expect(report.dailyRevenue).toBe(30)
    expect(report.monthlyRevenue).toBe(30)
    expect(report.totalOutstandingBalance).toBe(100) // 20 (stuA) + 80 (stuC)

    const summary = await getAdminSummary(supabase)
    expect(summary.totalStudents).toBe(3)
    expect(summary.recentPayments).toHaveLength(1)
    expect(summary.revenueByMonth).toHaveLength(6)

    // Student Portal scoped payload
    const portalA = await getStudentPortalMe(supabase, studentUserA)
    expect(portalA.student?.id).toBe(stuA.id)
    expect(portalA.currentPayment?.paidAmount).toBe(30)
    expect(portalA.currentPayment?.remaining).toBe(20)
    expect(portalA.receipts).toHaveLength(1)
    expect(portalA.attendance.summary.present).toBe(1)

    // Backup export
    const backup = await exportFullBackup(supabase)
    expect(backup.tables.students).toHaveLength(3)
    expect(backup.tables.receipts).toHaveLength(1)
    expect(backup.tables.attendance).toHaveLength(3)
  })
})
