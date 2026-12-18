import type { SupabaseClient } from '@supabase/supabase-js'
import { createClassSchema } from '#shared/schemas/classes'
import { upsertPaymentSchema } from '#shared/schemas/payments'
import { updateSchoolSettingsSchema } from '#shared/schemas/settings'
import { createStudentSchema } from '#shared/schemas/students'
import { describe, expect, it, vi } from 'vitest'
import { deleteAppUser, updateApproval } from '../../server/services/approvals.service'
import { deleteClass, listClasses } from '../../server/services/classes.service'
import { createClassEnrollmentRequest, reviewClassEnrollmentRequest } from '../../server/services/classRequests.service'
import { listDocumentFolders } from '../../server/services/documentFolders.service'
import { createDocumentDownloadUrl, listDocuments, uploadDocument } from '../../server/services/documents.service'
import { getPaymentsByMonth } from '../../server/services/payments.service'
import { getFinancialReport } from '../../server/services/reports.service'
import { exportFullBackup, uploadSchoolAsset } from '../../server/services/settings.service'
import { setStudentClasses } from '../../server/services/studentClasses.service'
import { getStudentPortalMe } from '../../server/services/studentPortal.service'
import { createStudent, updateStudentSelfProfile } from '../../server/services/students.service'
import { getAdminSummary } from '../../server/services/summary.service'
import { isAllowedOrigin } from '../../server/utils/authGuard'
import { deliverEventToPeer, registerLocalPeer } from '../../server/utils/realtime'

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
    | 'payments'
    | 'receipts'
    | 'document_folders'
    | 'documents'
    | 'announcements'
    | 'class_schedule'
    | 'school_settings'
    | 'class_enrollment_requests'
    | 'attendance'

interface BugHuntMockOptions {
  seed?: Partial<Record<TableName, Array<Record<string, any>>>>
  failFirstStudentInsertWith23505?: boolean
  failStudentClassInsertWith23505?: boolean
  enforceFolderCreatedByFk?: boolean
}

function createBugHuntSupabase(opts: BugHuntMockOptions = {}) {
  const db: Record<TableName, Array<Record<string, any>>> = {
    app_users: opts.seed?.app_users ? [...opts.seed.app_users] : [],
    classes: opts.seed?.classes ? [...opts.seed.classes] : [],
    students: opts.seed?.students ? [...opts.seed.students] : [],
    student_classes: opts.seed?.student_classes ? [...opts.seed.student_classes] : [],
    payments: opts.seed?.payments ? [...opts.seed.payments] : [],
    receipts: opts.seed?.receipts ? [...opts.seed.receipts] : [],
    document_folders: opts.seed?.document_folders ? [...opts.seed.document_folders] : [],
    documents: opts.seed?.documents ? [...opts.seed.documents] : [],
    announcements: opts.seed?.announcements ? [...opts.seed.announcements] : [],
    class_schedule: opts.seed?.class_schedule ? [...opts.seed.class_schedule] : [],
    school_settings: opts.seed?.school_settings
      ? [...opts.seed.school_settings]
      : [{
          id: 'default',
          school_name: 'Class Manager',
          teacher_name: 'Teacher',
          default_currency: 'USD',
          exchange_rate_khr: 4100,
          default_language: 'en',
          default_due_day: 5,
          payment_methods: ['cash', 'bank_transfer', 'khqr'],
          academic_year: '2026-2027',
        }],
    class_enrollment_requests: opts.seed?.class_enrollment_requests ? [...opts.seed.class_enrollment_requests] : [],
    attendance: opts.seed?.attendance ? [...opts.seed.attendance] : [],
  }

  let didFailStudentInsert = false
  let didFailStuClassInsert = false

  class MockQueryBuilder implements PromiseLike<{ data: any, count: number | null, error: any }> {
    private table: TableName
    private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
    private payload: any = null
    private headOnly = false
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private orders: Array<{ col: string, ascending: boolean }> = []
    private limitCount: number | null = null
    private singleMode: 'none' | 'single' | 'maybeSingle' = 'none'

    constructor(table: TableName) {
      this.table = table
    }

    select(_expr?: string, selectOpts?: { count?: 'exact', head?: boolean }) {
      this.headOnly = Boolean(selectOpts?.head)
      return this
    }

    insert(rows: Record<string, any> | Array<Record<string, any>>) {
      this.op = 'insert'
      this.payload = Array.isArray(rows) ? rows : [rows]
      return this
    }

    upsert(row: Record<string, any>) {
      this.op = 'upsert'
      this.payload = row
      return this
    }

    update(fields: Record<string, any>) {
      this.op = 'update'
      this.payload = fields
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
      const set = new Set(vals)
      this.filters.push(row => set.has(row[col]))
      return this
    }

    order(col: string, orderOpts: { ascending?: boolean } = {}) {
      this.orders.push({ col, ascending: orderOpts.ascending ?? true })
      return this
    }

    limit(n: number) {
      this.limitCount = n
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

    private execute(): Promise<{ data: any, count: number | null, error: any }> {
      const rows = db[this.table]
      const matches = (row: Record<string, any>) => this.filters.every(fn => fn(row))
      const now = new Date().toISOString()

      if (this.op === 'insert') {
        if (this.table === 'students' && opts.failFirstStudentInsertWith23505 && !didFailStudentInsert) {
          didFailStudentInsert = true
          // Simulate another concurrent request taking STU-YYYY-0001
          rows.push({
            id: crypto.randomUUID(),
            full_name: 'Concurrent Student',
            student_code: (this.payload as Array<Record<string, any>>)[0]?.student_code,
            active: true,
            created_at: now,
          })
          return Promise.resolve({
            data: null,
            count: null,
            error: { code: '23505', message: 'duplicate key value violates unique constraint "students_student_code_uidx"' },
          })
        }

        if (this.table === 'student_classes' && opts.failStudentClassInsertWith23505 && !didFailStuClassInsert) {
          didFailStuClassInsert = true
          return Promise.resolve({
            data: null,
            count: null,
            error: { code: '23505', message: 'duplicate key value violates unique constraint "student_classes_pkey"' },
          })
        }

        const inserted = (this.payload as Array<Record<string, any>>).map((item) => {
          const rec = {
            id: item.id ?? crypto.randomUUID(),
            created_at: item.created_at ?? now,
            updated_at: item.updated_at ?? now,
            ...item,
          }
          rows.push(rec)
          return { ...rec }
        })
        if (this.singleMode !== 'none')
          return Promise.resolve({ data: inserted[0] ?? null, count: null, error: null })
        return Promise.resolve({ data: inserted, count: inserted.length, error: null })
      }

      if (this.op === 'upsert') {
        const item = this.payload as Record<string, any>
        const idx = rows.findIndex(r => r.id === item.id || (r.student_id && r.student_id === item.student_id && r.period === item.period))
        let saved: Record<string, any>
        if (idx >= 0) {
          saved = { ...rows[idx], ...item }
          rows[idx] = saved
        }
        else {
          saved = { id: item.id ?? crypto.randomUUID(), created_at: now, ...item }
          rows.push(saved)
        }
        return Promise.resolve({ data: this.singleMode !== 'none' ? saved : [saved], count: 1, error: null })
      }

      if (this.op === 'update') {
        const updated: Array<Record<string, any>> = []
        for (let i = 0; i < rows.length; i++) {
          if (matches(rows[i]!)) {
            rows[i] = { ...rows[i], ...this.payload }
            updated.push({ ...rows[i] })
          }
        }
        if (this.singleMode !== 'none')
          return Promise.resolve({ data: updated[0] ?? null, count: updated.length, error: null })
        return Promise.resolve({ data: updated, count: updated.length, error: null })
      }

      if (this.op === 'delete') {
        if (this.table === 'app_users' && opts.enforceFolderCreatedByFk) {
          const deletingIds = new Set(rows.filter(matches).map(r => r.id))
          const dangling = db.document_folders.some(f => f.created_by && deletingIds.has(f.created_by))
          if (dangling) {
            return Promise.resolve({
              data: null,
              count: null,
              error: { code: '23503', message: 'update or delete on table "app_users" violates foreign key constraint "document_folders_created_by_fkey"' },
            })
          }
        }

        const removed: Array<Record<string, any>> = []
        const kept: Array<Record<string, any>> = []
        for (const row of rows) {
          if (matches(row))
            removed.push({ ...row })
          else
            kept.push(row)
        }
        db[this.table] = kept

        if (this.table === 'classes') {
          const deletedIds = new Set(removed.map(r => r.id))
          db.student_classes = db.student_classes.filter(sc => !deletedIds.has(sc.class_id))
          db.students = db.students.map(s => (s.class_id && deletedIds.has(s.class_id) ? { ...s, class_id: null } : s))
        }

        return Promise.resolve({ data: removed, count: removed.length, error: null })
      }

      const matched = rows.filter(matches).map((r) => {
        const copy = { ...r }
        if (this.table === 'students') {
          copy.app_users = db.app_users.find(u => u.id === r.app_user_id) ?? null
        }
        return copy
      })

      for (let i = this.orders.length - 1; i >= 0; i--) {
        const ord = this.orders[i]!
        matched.sort((a, b) => {
          const av = a[ord.col] ?? ''
          const bv = b[ord.col] ?? ''
          return ord.ascending
            ? String(av).localeCompare(String(bv))
            : String(bv).localeCompare(String(av))
        })
      }

      const limited = this.limitCount !== null ? matched.slice(0, this.limitCount) : matched
      if (this.headOnly)
        return Promise.resolve({ data: null, count: matched.length, error: null })
      if (this.singleMode !== 'none')
        return Promise.resolve({ data: limited[0] ?? null, count: matched.length, error: null })
      return Promise.resolve({ data: limited, count: matched.length, error: null })
    }
  }

  return {
    db,
    client: {
      from: (table: TableName) => new MockQueryBuilder(table),
      storage: {
        from: () => ({
          upload: async () => ({ data: {}, error: null }),
          remove: async () => ({ data: [], error: null }),
          createSignedUrl: async (path: string) => ({
            data: { signedUrl: `https://signed.local/${encodeURIComponent(path)}` },
            error: null,
          }),
        }),
      },
    } as unknown as SupabaseClient,
  }
}

describe('bug hunt security & access control regressions', () => {
  it('blocks private child folders and unlabelled docs inside grade-restricted folders from other grades', async () => {
    const g9ClassId = crypto.randomUUID()
    const g12ClassId = crypto.randomUUID()
    const g12RootFolderId = crypto.randomUUID()
    const g12SubfolderId = crypto.randomUUID()
    const g12SecretDocId = crypto.randomUUID()
    const publicDocId = crypto.randomUUID()

    const { client } = createBugHuntSupabase({
      seed: {
        classes: [
          {
            id: g9ClassId,
            subject: 'Mathematic',
            grade: 'Grade 9',
            teacher_name: 'Teacher',
            schedule_time: 'Mon 16:00',
            price: 15,
            currency: 'USD',
          },
          {
            id: g12ClassId,
            subject: 'Chemistry',
            grade: 'Grade 12',
            teacher_name: 'Teacher',
            schedule_time: 'Tue 16:00',
            price: 20,
            currency: 'USD',
          },
        ],
        document_folders: [
          {
            id: g12RootFolderId,
            name: 'Grade 12 Secret Root',
            parent_id: null,
            grade: 'Grade 12',
            academic_year: '2026-2027',
            class_id: null,
            is_public: false,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
          },
          {
            id: g12SubfolderId,
            name: 'Answer Keys',
            parent_id: g12RootFolderId,
            grade: null,
            academic_year: '2026-2027',
            class_id: null,
            is_public: false,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
          },
        ],
        documents: [
          {
            id: g12SecretDocId,
            title: 'BacII Answer Key',
            description: null,
            category: 'exam',
            class_id: null,
            grade: null,
            academic_year: '2026-2027',
            folder_id: g12SubfolderId,
            is_public: false,
            storage_path: 'secret.pdf',
            mime_type: 'application/pdf',
            size_bytes: 100,
            created_at: '2026-12-01T00:00:00Z',
          },
          {
            id: publicDocId,
            title: 'Public Formula Sheet',
            description: null,
            category: 'notes',
            class_id: null,
            grade: null,
            academic_year: '2026-2027',
            folder_id: null,
            is_public: true,
            storage_path: 'public.pdf',
            mime_type: 'application/pdf',
            size_bytes: 100,
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
      },
    })

    const g9Folders = await listDocumentFolders(client, {
      allowedClassIds: [g9ClassId],
      allowedGrades: ['Grade 9'],
    })
    expect(g9Folders).toHaveLength(0)

    const g9Docs = await listDocuments(client, {
      allowedClassIds: [g9ClassId],
      allowedGrades: ['Grade 9'],
    })
    expect(g9Docs.map(d => d.id)).toEqual([publicDocId])

    await expect(createDocumentDownloadUrl(client, g12SecretDocId, {
      allowedClassIds: [g9ClassId],
      allowedGrades: ['Grade 9'],
    })).rejects.toMatchObject({ statusCode: 403 })

    // Grade 12 student CAN access the nested folder and document
    const g12Folders = await listDocumentFolders(client, {
      allowedClassIds: [g12ClassId],
      allowedGrades: ['Grade 12'],
    })
    expect(g12Folders.map(f => f.id)).toContain(g12SubfolderId)
    expect(g12Folders.find(f => f.id === g12SubfolderId)?.documentCount).toBe(1)

    await expect(createDocumentDownloadUrl(client, g12SecretDocId, {
      allowedClassIds: [g12ClassId],
      allowedGrades: ['Grade 12'],
    })).resolves.toMatchObject({ title: 'BacII Answer Key' })
  })

  it('rejects cross-origin WebSocket upgrades with isAllowedOrigin', () => {
    expect(isAllowedOrigin('POST', 'https://app.example.com', undefined, 'https://app.example.com')).toBe(true)
    expect(isAllowedOrigin('POST', 'https://evil.example', undefined, 'https://app.example.com')).toBe(false)
  })

  it('blocks student self-reactivation and scrubs teacher notes, business counts, spoofed uploads, and revoked WS peers', async () => {
    const adminId = crypto.randomUUID()
    const inactiveUserId = crypto.randomUUID()
    const inactiveStuId = crypto.randomUUID()
    const activeUserId = crypto.randomUUID()
    const activeStuId = crypto.randomUUID()
    const classId = crypto.randomUUID()

    const { client, db } = createBugHuntSupabase({
      seed: {
        app_users: [
          { id: adminId, telegram_id: 1001, name: 'Admin', role: 'admin', status: 'approved', created_at: '2026-01-01T00:00:00Z' },
          { id: inactiveUserId, telegram_id: 1002, name: 'Suspended Stu', role: 'student', status: 'approved', created_at: '2026-01-02T00:00:00Z' },
          { id: activeUserId, telegram_id: 1003, name: 'Active Stu', role: 'student', status: 'approved', created_at: '2026-01-03T00:00:00Z' },
        ],
        classes: [
          { id: classId, subject: 'Chemistry', grade: 'Grade 12', teacher_name: 'T', schedule_time: 'Mon', price: 20, currency: 'USD', active: true },
        ],
        students: [
          {
            id: inactiveStuId,
            full_name: 'Suspended Stu',
            active: false,
            app_user_id: inactiveUserId,
            class_id: null,
            notes: 'Suspended by teacher',
            created_at: '2026-01-02T00:00:00Z',
          },
          {
            id: activeStuId,
            full_name: 'Active Stu',
            active: true,
            app_user_id: activeUserId,
            class_id: classId,
            notes: 'Private teacher reminder: scholarship check',
            created_at: '2026-01-03T00:00:00Z',
          },
        ],
      },
    })

    // 1. Deactivated student cannot self-reactivate via profile update or class request
    await expect(updateStudentSelfProfile(client, inactiveUserId, {
      full_name: 'Hacked Active',
      contact: null,
    })).rejects.toMatchObject({ statusCode: 403 })
    expect(db.students.find(s => s.id === inactiveStuId)?.active).toBe(false)

    await expect(createClassEnrollmentRequest(client, inactiveUserId, {
      class_id: classId,
    })).rejects.toMatchObject({ statusCode: 403 })
    expect(db.students.find(s => s.id === inactiveStuId)?.active).toBe(false)

    // Admin approval CAN reactivate
    await updateApproval(client, adminId, inactiveUserId, { status: 'approved', role: 'student' })
    expect(db.students.find(s => s.id === inactiveStuId)?.active).toBe(true)

    // Admin reviewing a class request reactivates and enrolls cleanly
    const reqId = crypto.randomUUID()
    db.students[0]!.active = false
    db.class_enrollment_requests.push({
      id: reqId,
      app_user_id: inactiveUserId,
      student_id: inactiveStuId,
      class_id: classId,
      status: 'pending',
      note: null,
      created_at: '2026-01-05T00:00:00Z',
      updated_at: '2026-01-05T00:00:00Z',
    })
    await reviewClassEnrollmentRequest(client, adminId, reqId, { status: 'approved' })
    expect(db.students.find(s => s.id === inactiveStuId)?.active).toBe(true)

    // 2. Teacher private notes are scrubbed from Student Portal & self-profile update
    const portal = await getStudentPortalMe(client, activeUserId)
    expect(portal.student?.notes).toBeNull()
    const selfUpdated = await updateStudentSelfProfile(client, activeUserId, {
      full_name: 'Active Stu',
      contact: '012345678',
    })
    expect(selfUpdated?.notes).toBeNull()

    // 3. Student class listing hides teacher enrollment counts
    const adminClasses = await listClasses(client, { activeOnly: true })
    expect(adminClasses[0]?.studentCount).toBe(2)
    const studentClasses = await listClasses(client, { activeOnly: true, hideStudentCounts: true })
    expect(studentClasses[0]?.studentCount).toBe(0)

    // 4. Upload validation rejects extension smuggling & HTML/SVG XSS payloads
    const htmlPayload = new TextEncoder().encode('<!doctype html><script>alert(1)</script>')
    const svgPayload = new TextEncoder().encode('<svg onload="alert(1)"></svg>')
    await expect(uploadDocument(client, {
      filename: 'payload.html',
      reportedMime: 'application/pdf',
      data: new Uint8Array([1, 2, 3]),
      title: 'Evil HTML',
      description: null,
      category: 'general',
      uploadedBy: adminId,
    })).rejects.toMatchObject({ statusCode: 400 })

    await expect(uploadDocument(client, {
      filename: 'disguised.pdf',
      reportedMime: 'application/pdf',
      data: htmlPayload,
      title: 'Disguised HTML',
      description: null,
      category: 'general',
      uploadedBy: adminId,
    })).rejects.toMatchObject({ statusCode: 400 })

    await expect(uploadSchoolAsset(client, 'logo', {
      filename: 'logo.svg',
      reportedMime: 'image/png',
      data: new Uint8Array([1, 2, 3]),
    })).rejects.toMatchObject({ statusCode: 400 })

    await expect(uploadSchoolAsset(client, 'logo', {
      filename: 'logo.png',
      reportedMime: 'image/png',
      data: svgPayload,
    })).rejects.toMatchObject({ statusCode: 400 })

    // 5. Targeted WS revocation closes peer & unregisters so further broadcasts drop
    const sent: string[] = []
    let closedCode: number | undefined
    let revokeCalled = false
    const entry = registerLocalPeer(
      {
        id: 'peer-test-revoke',
        send: data => sent.push(data),
        close: (code) => {
          closedCode = code
        },
      },
      {
        userId: activeUserId,
        role: 'admin',
        status: 'approved',
        onRevoke: () => {
          revokeCalled = true
        },
      },
    )

    deliverEventToPeer(entry, {
      id: 'evt-revoke-1',
      topics: ['approvals'],
      targetUserId: activeUserId,
      authChanged: true,
      ts: 1700000000000,
    })

    expect(sent).toHaveLength(1)
    expect(JSON.parse(sent[0]!).type).toBe('auth_changed')
    expect(revokeCalled).toBe(true)
    expect(closedCode).toBe(1012)
  })
})

describe('bug hunt database integrity & concurrency regressions', () => {
  it('clears document_folders.created_by before deleting an admin user and promotes primary class on deleteClass', async () => {
    const admin1Id = crypto.randomUUID()
    const admin2Id = crypto.randomUUID()
    const chemId = crypto.randomUUID()
    const mathId = crypto.randomUUID()
    const stuId = crypto.randomUUID()

    const { client, db } = createBugHuntSupabase({
      enforceFolderCreatedByFk: true,
      seed: {
        app_users: [
          { id: admin1Id, telegram_id: 1, name: 'Admin 1', role: 'admin', status: 'approved', created_at: '2026-01-01T00:00:00Z' },
          { id: admin2Id, telegram_id: 2, name: 'Admin 2', role: 'admin', status: 'approved', created_at: '2026-01-02T00:00:00Z' },
        ],
        classes: [
          { id: chemId, subject: 'Chemistry', grade: 'Grade 12', teacher_name: 'T', schedule_time: 'Mon', price: 15, currency: 'USD', active: true },
          { id: mathId, subject: 'Mathematic', grade: 'Grade 12', teacher_name: 'T', schedule_time: 'Tue', price: 20, currency: 'USD', active: true },
        ],
        students: [
          { id: stuId, full_name: 'Dara', active: true, class_id: chemId, created_at: '2026-01-01T00:00:00Z' },
        ],
        student_classes: [
          { student_id: stuId, class_id: chemId, enrolled_at: '2026-01-01T00:00:00Z' },
          { student_id: stuId, class_id: mathId, enrolled_at: '2026-01-02T00:00:00Z' },
        ],
        document_folders: [
          { id: crypto.randomUUID(), name: 'Admin 2 Folder', created_by: admin2Id, parent_id: null, is_public: false },
        ],
      },
    })

    await expect(deleteAppUser(client, admin1Id, admin2Id)).resolves.toEqual({ ok: true, deletedId: admin2Id })
    expect(db.document_folders[0]?.created_by).toBeNull()

    await deleteClass(client, chemId)
    expect(db.students.find(s => s.id === stuId)?.class_id).toBe(mathId)

    const backup = await exportFullBackup(client)
    expect(backup.tables).toHaveProperty('student_classes')
    expect(backup.tables).toHaveProperty('document_folders')
    expect(backup.tables).toHaveProperty('class_enrollment_requests')
  })

  it('retries duplicate auto-generated student_code on 23505 and ignores duplicate student_classes insert', async () => {
    const classId = crypto.randomUUID()
    const { client } = createBugHuntSupabase({
      failFirstStudentInsertWith23505: true,
      failStudentClassInsertWith23505: true,
      seed: {
        classes: [
          { id: classId, subject: 'Chemistry', grade: 'Grade 12', teacher_name: 'T', schedule_time: 'Mon', price: 15, currency: 'USD', active: true },
        ],
      },
    })

    const stu = await createStudent(client, {
      full_name: 'Retry Student',
      class_id: classId,
    })
    expect(stu?.student_code).toMatch(/^STU-\d{4}-0002$/)

    const class2 = crypto.randomUUID()
    await expect(setStudentClasses(client, String(stu!.id), [classId, class2])).resolves.toEqual([classId, class2])
  })
})

describe('bug hunt billing, financial reports, and KHR schema regressions', () => {
  it('splits multi-class revenue proportionally in getFinancialReport and caps receipts on downward edits', async () => {
    const chemId = crypto.randomUUID()
    const mathId = crypto.randomUUID()
    const stuId = crypto.randomUUID()
    const payId = crypto.randomUUID()
    const todayIso = new Date().toISOString().slice(0, 10)
    const month = todayIso.slice(0, 7)

    const { client } = createBugHuntSupabase({
      seed: {
        classes: [
          { id: chemId, subject: 'Chemistry', grade: 'Grade 12', teacher_name: 'T', schedule_time: 'Mon', price: 10, currency: 'USD' },
          { id: mathId, subject: 'Mathematic', grade: 'Grade 12', teacher_name: 'T', schedule_time: 'Tue', price: 30, currency: 'USD' },
        ],
        students: [
          { id: stuId, full_name: 'Sokha', student_code: 'STU-2026-0001', active: true, class_id: chemId },
        ],
        student_classes: [
          { student_id: stuId, class_id: chemId, enrolled_at: '2026-01-01T00:00:00Z' },
          { student_id: stuId, class_id: mathId, enrolled_at: '2026-01-02T00:00:00Z' },
        ],
        payments: [
          {
            id: payId,
            student_id: stuId,
            period: `${month}-01`,
            amount: 40,
            paid_amount: 20, // Downward-edited from 30 -> 20
            currency: 'USD',
            status: 'partial',
            payment_method: 'cash',
            paid_at: `${todayIso}T09:00:00.000Z`,
          },
        ],
        receipts: [
          {
            id: crypto.randomUUID(),
            payment_id: payId,
            student_id: stuId,
            receipt_number: `RCP-${month.replace('-', '')}-0001`,
            student_name_snapshot: 'Sokha',
            period: `${month}-01`,
            amount_paid: 30,
            remaining_balance: 10,
            payment_date: `${todayIso}T08:00:00.000Z`,
            created_at: `${todayIso}T08:00:00.000Z`,
          },
          {
            id: crypto.randomUUID(),
            payment_id: payId,
            student_id: stuId,
            receipt_number: `RCP-${month.replace('-', '')}-0002`,
            student_name_snapshot: 'Sokha',
            period: `${month}-01`,
            amount_paid: 20,
            remaining_balance: 20,
            payment_date: `${todayIso}T09:00:00.000Z`,
            created_at: `${todayIso}T09:00:00.000Z`,
          },
        ],
      },
    })

    const report = await getFinancialReport(client, { from: `${month}-01`, to: todayIso })
    expect(report.dailyRevenue).toBe(20)
    expect(report.filteredRevenue).toBe(20)

    const chemBucket = report.revenueByClass.find(c => c.classId === chemId)
    const mathBucket = report.revenueByClass.find(c => c.classId === mathId)
    // 10/40 = 25% of 20 = 5, 30/40 = 75% of 20 = 15
    expect(chemBucket?.collected).toBe(5)
    expect(chemBucket?.outstanding).toBe(5)
    expect(mathBucket?.collected).toBe(15)
    expect(mathBucket?.outstanding).toBe(15)
  })

  it('keeps past-month payments for inactive students without inflating active KPI counts and recovers stale $0 in studentPortal', async () => {
    const chemId = crypto.randomUUID()
    const inactiveStuId = crypto.randomUUID()
    const portalUserId = crypto.randomUUID()
    const portalStuId = crypto.randomUUID()
    const pastMonth = '2025-01'
    const currentMonth = new Date().toISOString().slice(0, 7)

    const { client } = createBugHuntSupabase({
      seed: {
        app_users: [
          { id: portalUserId, telegram_id: 99, name: 'Portal Stu', role: 'student', status: 'approved', created_at: '2026-01-01T00:00:00Z' },
        ],
        classes: [
          { id: chemId, subject: 'Chemistry', grade: 'Grade 12', teacher_name: 'T', schedule_time: 'Mon', price: 25, currency: 'USD', active: true },
        ],
        students: [
          {
            id: inactiveStuId,
            full_name: 'Graduated Student',
            active: false,
            class_id: null,
            created_at: '2025-01-01T00:00:00Z',
          },
          {
            id: portalStuId,
            full_name: 'Portal Stu',
            active: true,
            app_user_id: portalUserId,
            class_id: chemId,
            created_at: '2026-01-01T00:00:00Z',
          },
        ],
        payments: [
          {
            id: crypto.randomUUID(),
            student_id: inactiveStuId,
            period: `${pastMonth}-01`,
            amount: 25,
            paid_amount: 25,
            currency: 'USD',
            status: 'paid',
            payment_method: 'cash',
            paid_at: `${pastMonth}-02T00:00:00Z`,
          },
          {
            id: crypto.randomUUID(),
            student_id: inactiveStuId,
            period: `${currentMonth}-01`,
            amount: 25,
            paid_amount: 0,
            currency: 'USD',
            status: 'unpaid',
            payment_method: 'cash',
            paid_at: null,
          },
          {
            // Stale $0 invoice created before student enrolled in Chemistry
            id: crypto.randomUUID(),
            student_id: portalStuId,
            period: `${currentMonth}-01`,
            amount: 0,
            paid_amount: 0,
            currency: 'USD',
            status: 'paid',
            payment_method: 'cash',
            paid_at: null,
          },
        ],
      },
    })

    const pastMonthData = await getPaymentsByMonth(client, pastMonth)
    expect(pastMonthData.items.map(i => i.studentId)).toContain(inactiveStuId)

    const currentMonthData = await getPaymentsByMonth(client, currentMonth)
    expect(currentMonthData.items.map(i => i.studentId)).not.toContain(inactiveStuId)

    const summary = await getAdminSummary(client)
    expect(summary.totalActiveStudents).toBe(1)
    expect(summary.unassignedStudentsCount).toBe(0)

    const portal = await getStudentPortalMe(client, portalUserId)
    expect(portal.currentPayment?.amount).toBe(25)
    expect(portal.currentPayment?.remaining).toBe(25)
  })

  it('allows Cambodian Riel (KHR) tuition values above 100,000 and normalizes settings academic_year', () => {
    expect(createClassSchema.safeParse({
      subject: 'Chemistry',
      grade: 'Grade 12',
      teacher_name: 'Teacher',
      schedule_time: 'Mon 16:00',
      price: 250000,
      currency: 'KHR',
    }).success).toBe(true)

    expect(upsertPaymentSchema.safeParse({
      studentId: crypto.randomUUID(),
      month: '2026-12',
      amount: 250000,
      paidAmount: 250000,
      currency: 'KHR',
    }).success).toBe(true)

    expect(createStudentSchema.safeParse({
      full_name: 'Bora',
      custom_fee_override: 300000,
      discount_amount: 50000,
    }).success).toBe(true)

    const parsedSettings = updateSchoolSettingsSchema.parse({
      academic_year: ' 2026 / 2027 ',
    })
    expect(parsedSettings.academic_year).toBe('2026-2027')
  })

  it('inherits parent folder class_id even when doc.grade is set, fails closed on DB error, preserves omitted self-profile fields, and resolves overdue on otherInvoices', async () => {
    const classAId = crypto.randomUUID()
    const classBId = crypto.randomUUID()
    const folderAId = crypto.randomUUID()
    const docId = crypto.randomUUID()
    const userId = crypto.randomUUID()
    const studentId = crypto.randomUUID()
    const currentMonth = new Date().toISOString().slice(0, 7)

    const { client } = createBugHuntSupabase({
      seed: {
        classes: [
          {
            id: classAId,
            subject: 'Chemistry',
            grade: 'Grade 12',
            teacher_name: 'Teacher A',
            schedule_time: 'Mon 16:00',
            price: 20,
            currency: 'USD',
            active: true,
          },
          {
            id: classBId,
            subject: 'Mathematic',
            grade: 'Grade 12',
            teacher_name: 'Teacher B',
            schedule_time: 'Tue 16:00',
            price: 20,
            currency: 'USD',
            active: true,
          },
        ],
        document_folders: [
          {
            id: folderAId,
            name: 'Class A Exclusive',
            parent_id: null,
            grade: 'Grade 12',
            academic_year: '2026-2027',
            class_id: classAId,
            is_public: false,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
          },
        ],
        documents: [
          {
            id: docId,
            title: 'Class A Quiz',
            description: null,
            category: 'exam',
            class_id: null,
            grade: 'Grade 12',
            academic_year: '2026-2027',
            folder_id: folderAId,
            is_public: false,
            storage_path: 'quiz.pdf',
            mime_type: 'application/pdf',
            size_bytes: 100,
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
        app_users: [
          { id: userId, role: 'student', status: 'approved', name: 'Student B' },
        ],
        students: [
          {
            id: studentId,
            app_user_id: userId,
            full_name: 'Student B',
            contact: '012345678',
            parent_phone: '098765432',
            gender: 'female',
            address: 'Phnom Penh',
            class_id: classBId,
            active: true,
            discount_amount: 0,
            is_free_tuition: false,
          },
        ],
        student_classes: [
          { student_id: studentId, class_id: classBId },
        ],
        payments: [
          {
            id: crypto.randomUUID(),
            student_id: studentId,
            period: `${currentMonth}-01`,
            amount: 20,
            paid_amount: 0,
            currency: 'USD',
            status: 'unpaid',
            due_date: '2026-12-05',
          },
          {
            id: crypto.randomUUID(),
            student_id: studentId,
            period: '2024-01-01',
            amount: 20,
            paid_amount: 5,
            currency: 'USD',
            status: 'partial',
            due_date: '2024-01-05',
          },
        ],
      },
    })

    // Student in Class B (same Grade 12) must NOT see or download Class A folder's document even when doc.grade is set
    const classBDocs = await listDocuments(client, {
      allowedClassIds: [classBId],
      allowedGrades: ['Grade 12'],
    })
    expect(classBDocs).toHaveLength(0)

    await expect(createDocumentDownloadUrl(client, docId, {
      allowedClassIds: [classBId],
      allowedGrades: ['Grade 12'],
    })).rejects.toMatchObject({ statusCode: 403 })

    // Folder count for Class B must also exclude the private Class A document
    const classBFolders = await listDocumentFolders(client, {
      allowedClassIds: [classBId],
      allowedGrades: ['Grade 12'],
    })
    expect(classBFolders).toHaveLength(0)

    // Non-migration DB failure on document_folders must fail closed (500), never leak folder-scoped docs
    const brokenFolderClient = {
      from(table: string) {
        if (table === 'document_folders') {
          const chain: Record<string, any> = {
            select: () => chain,
            then: (resolve: (val: any) => void) => resolve({
              data: null,
              error: { code: '57014', message: 'canceling statement due to statement timeout' },
            }),
          }
          return chain
        }
        return client.from(table)
      },
    } as unknown as SupabaseClient

    await expect(listDocuments(brokenFolderClient, {
      allowedClassIds: [classBId],
      allowedGrades: ['Grade 12'],
    })).rejects.toMatchObject({ statusCode: 500 })

    // Partial self-profile update must preserve omitted optional fields
    const updatedProfile = await updateStudentSelfProfile(client, userId, {
      full_name: 'Student B Updated',
    })
    expect(updatedProfile?.full_name).toBe('Student B Updated')
    expect(updatedProfile?.contact).toBe('012345678')
    expect(updatedProfile?.parent_phone).toBe('098765432')
    expect(updatedProfile?.gender).toBe('female')
    expect(updatedProfile?.address).toBe('Phnom Penh')

    // studentPortal must resolve overdue status on otherInvoices and exclude current month
    const portal = await getStudentPortalMe(client, userId)
    expect(portal.otherInvoices).toHaveLength(1)
    expect(portal.otherInvoices?.[0]?.status).toBe('overdue')
    expect(portal.otherInvoices?.[0]?.period).toBe('2024-01-01')
  })
})
