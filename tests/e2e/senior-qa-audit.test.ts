import type { SupabaseClient } from '@supabase/supabase-js'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { cancelClassEnrollmentRequest, createClassEnrollmentRequest, reviewClassEnrollmentRequest } from '../../server/services/classRequests.service'
import { generateMonthlyInvoices, getPaymentsByMonth } from '../../server/services/payments.service'
import { getFinancialReport } from '../../server/services/reports.service'
import { getStudentPortalMe } from '../../server/services/studentPortal.service'
import { getStudentAccessScopeForUser, getStudentDetail, listStudents, updateStudentSelfProfile } from '../../server/services/students.service'
import { convertCurrencyAmount, sumClassesTuition } from '../../shared/utils/tuition'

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

function createAuditSupabase(seed: Partial<MemoryDb> = {}): SupabaseClient {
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
        exchange_rate_khr: 4000,
        default_language: 'en',
        default_due_day: 5,
        payment_methods: ['cash', 'bank_transfer', 'khqr'],
        academic_year: '2026-2027',
        updated_at: new Date().toISOString(),
      },
    ],
  }

  let seq = 500
  const nextId = (prefix: string) => {
    seq += 1
    return `${prefix}-0000-0000-0000-${String(seq).padStart(12, '0')}`
  }

  function buildTableQuery(table: TableName) {
    let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
    let payload: any = null
    let conflictCols: string[] = []
    const filters: Array<(row: Record<string, any>) => boolean> = []
    let orderCol: string | null = null
    let orderAsc = true
    let limitCount: number | null = null

    function execute() {
      const rows = db[table]
      const matches = (r: Record<string, any>) => filters.every(fn => fn(r))

      if (op === 'select') {
        let res = rows.filter(matches).map((row) => {
          const cloned = { ...row }
          if (table === 'students' && row.app_user_id) {
            cloned.app_users = db.app_users.find(u => u.id === row.app_user_id) ?? null
          }
          return cloned
        })
        if (orderCol) {
          const col = orderCol
          res.sort((a, b) => {
            const av = a[col] ?? ''
            const bv = b[col] ?? ''
            if (av === bv)
              return 0
            const cmp = av > bv ? 1 : -1
            return orderAsc ? cmp : -cmp
          })
        }
        if (limitCount !== null)
          res = res.slice(0, limitCount)
        return { data: res, error: null, count: res.length }
      }

      if (op === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload]
        const inserted: Array<Record<string, any>> = []
        for (const item of list) {
          const record = {
            id: item.id ?? nextId(table.slice(0, 8).padEnd(8, '0')),
            created_at: item.created_at ?? new Date().toISOString(),
            updated_at: item.updated_at ?? new Date().toISOString(),
            ...item,
          }
          rows.push(record)
          inserted.push({ ...record })
        }
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null }
      }

      if (op === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload]
        const out: Array<Record<string, any>> = []
        for (const item of list) {
          const idx = rows.findIndex(r => conflictCols.every(col => r[col] === item[col]))
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item, updated_at: new Date().toISOString() }
            out.push({ ...rows[idx] })
          }
          else {
            const record = {
              id: item.id ?? nextId(table.slice(0, 8).padEnd(8, '0')),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              ...item,
            }
            rows.push(record)
            out.push({ ...record })
          }
        }
        return { data: Array.isArray(payload) ? out : out[0], error: null }
      }

      if (op === 'update') {
        const updated: Array<Record<string, any>> = []
        for (let i = 0; i < rows.length; i++) {
          if (matches(rows[i]!)) {
            rows[i] = { ...rows[i], ...payload }
            updated.push({ ...rows[i] })
          }
        }
        return { data: updated, error: null }
      }

      const deleted: Array<Record<string, any>> = []
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matches(rows[i]!)) {
          deleted.push(rows[i]!)
          rows.splice(i, 1)
        }
      }
      return { data: deleted, error: null }
    }

    const chain: Record<string, any> = {
      select: () => chain,
      insert: (data: any) => {
        op = 'insert'
        payload = data
        return chain
      },
      upsert: (data: any, opts?: { onConflict?: string }) => {
        op = 'upsert'
        payload = data
        conflictCols = opts?.onConflict ? opts.onConflict.split(',').map(s => s.trim()) : []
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
        filters.push(r => r[col] === val)
        return chain
      },
      in: (col: string, vals: any[]) => {
        const set = new Set(vals)
        filters.push(r => set.has(r[col]))
        return chain
      },
      is: (col: string, val: any) => {
        filters.push(r => (r[col] ?? null) === val)
        return chain
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderCol = col
        orderAsc = opts?.ascending !== false
        return chain
      },
      limit: (count: number) => {
        limitCount = count
        return chain
      },
      maybeSingle: async () => {
        const res = execute()
        if (Array.isArray(res.data))
          return { data: res.data[0] ?? null, error: null }
        return { data: res.data ?? null, error: null }
      },
      single: async () => {
        const res = execute()
        if (Array.isArray(res.data)) {
          return res.data[0]
            ? { data: res.data[0], error: null }
            : { data: null, error: { code: 'PGRST116', message: 'No rows found' } }
        }
        return { data: res.data, error: null }
      },
      then: (resolve: (val: any) => void) => resolve(execute()),
    }
    return chain
  }

  return {
    from: (table: string) => buildTableQuery(table as TableName),
  } as unknown as SupabaseClient
}

function collectFiles(rootDir: string, exts: string[]): string[] {
  const out: string[] = []
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const full = join(rootDir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.nuxt' || entry.name === '.output')
        continue
      out.push(...collectFiles(full, exts))
    }
    else if (exts.some(ext => entry.name.endsWith(ext))) {
      out.push(full)
    }
  }
  return out
}

describe('senior QA audit — multi-currency tuition, access controls & static security', () => {
  it('converts and sums mixed-currency multi-class tuition accurately without drift', () => {
    expect(convertCurrencyAmount(60_000, 'REIL', 'USD', 4000)).toBe(15)
    expect(convertCurrencyAmount(15, 'USD', 'KHR', 4000)).toBe(60_000)
    expect(convertCurrencyAmount(12.5, 'USD', 'USD', 4000)).toBe(12.5)
    expect(convertCurrencyAmount(25, 'EUR', 'USD', 4000)).toBe(25)

    expect(
      sumClassesTuition(
        [
          { price: 15, currency: 'USD' },
          { price: 60_000, currency: 'KHR' },
        ],
        { exchangeRateKhr: 4000 },
      ),
    ).toEqual({
      total: 30,
      currency: 'USD',
      convertedAny: true,
    })

    expect(
      sumClassesTuition(
        [
          { price: 60_000, currency: 'REIL' },
          { price: 15, currency: 'USD' },
        ],
        { exchangeRateKhr: 4000 },
      ),
    ).toEqual({
      total: 120_000,
      currency: 'KHR',
      convertedAny: true,
    })

    expect(
      sumClassesTuition(
        [
          { price: 12.5, currency: 'USD' },
          { price: 17.5, currency: 'USD' },
        ],
        { exchangeRateKhr: 4100 },
      ),
    ).toEqual({
      total: 30,
      currency: 'USD',
      convertedAny: false,
    })
  })

  it('computes currency-accurate tuition across students, payments, portal, and financial reports', async () => {
    const classUsd = '11111111-1111-4111-8111-111111111111'
    const classKhr = '22222222-2222-4222-8222-222222222222'
    const studentId = '33333333-3333-4333-8333-333333333333'
    const userId = '44444444-4444-4444-8444-444444444444'
    const currentMonth = new Date().toISOString().slice(0, 7)

    const supabase = createAuditSupabase({
      app_users: [
        { id: userId, telegram_id: 1001, name: 'Dara', username: 'dara', role: 'student', status: 'approved' },
      ],
      classes: [
        {
          id: classUsd,
          subject: 'Chemistry',
          grade: 'Grade 12',
          group_name: 'Morning',
          teacher_name: 'Sros',
          schedule_time: 'Mon, Wed, Fri · 4:00 PM – 5:00 PM',
          price: 15,
          currency: 'USD',
          active: true,
        },
        {
          id: classKhr,
          subject: 'Mathematic',
          grade: 'Grade 12',
          group_name: 'Evening',
          teacher_name: 'Sros',
          schedule_time: 'Tue & Thu · 6:00 PM – 7:30 PM',
          price: 60_000,
          currency: 'KHR',
          active: true,
        },
      ],
      students: [
        {
          id: studentId,
          full_name: 'Dara Chan',
          student_code: 'STU-2026-0001',
          active: true,
          app_user_id: userId,
          class_id: classUsd,
          discount_amount: 0,
          is_free_tuition: false,
          created_at: new Date().toISOString(),
        },
      ],
      student_classes: [
        { id: 'sc-1', student_id: studentId, class_id: classUsd, enrolled_at: '2026-12-01T00:00:00Z' },
        { id: 'sc-2', student_id: studentId, class_id: classKhr, enrolled_at: '2026-12-02T00:00:00Z' },
      ],
    })

    const listed = await listStudents(supabase)
    expect(listed).toHaveLength(1)
    expect(listed[0]?.effectiveMonthlyFee).toBe(30)

    const detail = await getStudentDetail(supabase, studentId)
    expect(detail.student.effectiveMonthlyFee).toBe(30)

    const monthBefore = await getPaymentsByMonth(supabase, currentMonth)
    expect(monthBefore.items[0]?.amount).toBe(30)
    expect(monthBefore.items[0]?.currency).toBe('USD')

    const generated = await generateMonthlyInvoices(supabase, currentMonth)
    expect(generated.createdCount).toBe(1)

    const portal = await getStudentPortalMe(supabase, userId)
    expect(portal.currentPayment?.amount).toBe(30)
    expect(portal.currentPayment?.currency).toBe('USD')

    // Mark the $30 payment as paid and confirm financial report splits $15 / $15 proportionally (not $0.01 / $29.99)
    const todayIso = new Date().toISOString().slice(0, 10)
    const period = `${currentMonth}-01`
    await supabase
      .from('payments')
      .update({ status: 'paid', paid_amount: 30, paid_at: `${todayIso}T08:00:00Z` })
      .eq('student_id', studentId)
      .eq('period', period)

    const report = await getFinancialReport(supabase, {
      from: `${currentMonth}-01`,
      to: todayIso >= `${currentMonth}-01` ? todayIso : `${currentMonth}-28`,
    })
    const usdBucket = report.revenueByClass.find(c => c.classId === classUsd)
    const khrBucket = report.revenueByClass.find(c => c.classId === classKhr)
    expect(usdBucket?.collected).toBe(15)
    expect(khrBucket?.collected).toBe(15)
  })

  it('blocks approving enrollment into an archived class while still allowing rejection', async () => {
    const adminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const studentUserId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const studentId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const archivedClassId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const reqId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

    const supabase = createAuditSupabase({
      app_users: [
        { id: adminId, telegram_id: 9001, name: 'Admin', role: 'admin', status: 'approved' },
        { id: studentUserId, telegram_id: 9002, name: 'Sokha', role: 'student', status: 'approved' },
      ],
      classes: [
        {
          id: archivedClassId,
          subject: 'Chemistry',
          grade: 'Grade 11',
          teacher_name: 'Sros',
          schedule_time: 'Mon · 4:00 PM – 5:00 PM',
          price: 15,
          currency: 'USD',
          active: false,
        },
      ],
      students: [
        { id: studentId, full_name: 'Sokha', active: true, app_user_id: studentUserId, class_id: null },
      ],
      class_enrollment_requests: [
        {
          id: reqId,
          app_user_id: studentUserId,
          student_id: studentId,
          class_id: archivedClassId,
          status: 'pending',
          note: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    })

    await expect(
      reviewClassEnrollmentRequest(supabase, adminId, reqId, { status: 'approved' }),
    ).rejects.toThrow(/archived class/i)

    const rejected = await reviewClassEnrollmentRequest(supabase, adminId, reqId, { status: 'rejected' })
    expect(rejected.status).toBe('rejected')
  })

  it('revokes inactive students and prevents cross-student class request cancellation', async () => {
    const inactiveUserId = '10101010-1010-4010-8010-101010101010'
    const otherUserId = '20202020-2020-4020-8020-202020202020'
    const activeClassId = '30303030-3030-4030-8030-303030303030'
    const otherReqId = '40404040-4040-4040-8040-404040404040'

    const supabase = createAuditSupabase({
      app_users: [
        { id: inactiveUserId, telegram_id: 5001, name: 'Inactive', role: 'student', status: 'approved' },
        { id: otherUserId, telegram_id: 5002, name: 'Active', role: 'student', status: 'approved' },
      ],
      classes: [
        {
          id: activeClassId,
          subject: 'Mathematic',
          grade: 'Grade 10',
          teacher_name: 'Sros',
          schedule_time: 'Tue & Thu · 5:00 PM – 6:00 PM',
          price: 15,
          currency: 'USD',
          active: true,
        },
      ],
      students: [
        { id: 'stu-inactive', full_name: 'Inactive Stu', active: false, app_user_id: inactiveUserId, class_id: activeClassId },
        { id: 'stu-other', full_name: 'Other Stu', active: true, app_user_id: otherUserId, class_id: null },
      ],
      class_enrollment_requests: [
        {
          id: otherReqId,
          app_user_id: otherUserId,
          student_id: 'stu-other',
          class_id: activeClassId,
          status: 'pending',
          note: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    })

    const scope = await getStudentAccessScopeForUser(supabase, inactiveUserId)
    expect(scope).toEqual({ classIds: [], grades: [] })

    await expect(
      createClassEnrollmentRequest(supabase, inactiveUserId, { class_id: activeClassId }),
    ).rejects.toThrow(/inactive/i)

    await expect(
      updateStudentSelfProfile(supabase, inactiveUserId, { full_name: 'Changed Name' }),
    ).rejects.toThrow(/inactive/i)

    await expect(
      cancelClassEnrollmentRequest(supabase, inactiveUserId, otherReqId),
    ).rejects.toThrow(/own class application/i)
  })

  it('enforces API auth/CSRF/UUID guards, Cloudflare Workers compatibility, and i18n EN↔KM parity', () => {
    const repoRoot = process.cwd()
    const apiFiles = collectFiles(join(repoRoot, 'server/api'), ['.ts'])

    const mutatingNoOriginAllowlist = new Set([
      'server/api/payments/payway-return.post.ts',
      'server/api/payments/payway/webhook.post.ts',
      'server/api/telegram/webhook.post.ts',
      'server/api/auth/mobile-code/exchange.post.ts',
    ])
    const publicOrCustomAuthAllowlist = new Set([
      'server/api/auth/logout.post.ts',
      'server/api/auth/me.get.ts',
      'server/api/auth/mobile-code/exchange.post.ts',
      'server/api/auth/telegram/callback.get.ts',
      'server/api/auth/telegram/start.get.ts',
      'server/api/payments/payway-return.post.ts',
      'server/api/payments/payway/webhook.post.ts',
      'server/api/public/documents/[id]/download.get.ts',
      'server/api/public/documents/index.get.ts',
      'server/api/settings/public.get.ts',
      'server/api/telegram/webhook.post.ts',
      'server/api/ws.ts',
    ])

    for (const absPath of apiFiles) {
      const rel = relative(repoRoot, absPath).replaceAll('\\', '/')
      const src = readFileSync(absPath, 'utf-8')
      const isMutation = rel.endsWith('.post.ts') || rel.endsWith('.patch.ts') || rel.endsWith('.delete.ts')

      if (isMutation && !mutatingNoOriginAllowlist.has(rel)) {
        expect(src, `${rel} must enforce checkOrigin(event)`).toContain('checkOrigin(')
      }
      if (!publicOrCustomAuthAllowlist.has(rel)) {
        expect(src, `${rel} must call requireUser(event)`).toContain('requireUser(')
      }
      if (rel.includes('[id]')) {
        expect(src, `${rel} must validate [id] via parseUuidParam`).toContain('parseUuidParam(')
      }
    }

    for (const dir of ['server', 'shared', 'app']) {
      for (const absPath of collectFiles(join(repoRoot, dir), ['.ts', '.vue'])) {
        const rel = relative(repoRoot, absPath).replaceAll('\\', '/')
        const src = readFileSync(absPath, 'utf-8')
        expect(src, `${rel} must not import node: modules (Cloudflare Workers)`).not.toMatch(/from\s+['"]node:/)
      }
    }

    const i18nSrc = readFileSync(join(repoRoot, 'app/constants/i18n.ts'), 'utf-8')
    const enBlock = i18nSrc.match(/const en = \{([\s\S]*?)\} as const/)?.[1] ?? ''
    const kmBlock = i18nSrc.match(/const km: Record<I18nKey, string> = \{([\s\S]*?)\n\}/)?.[1] ?? ''
    const enKeys = [...enBlock.matchAll(/'([^']+)'\s*:/g)].map(m => m[1]!).sort()
    const kmKeys = [...kmBlock.matchAll(/'([^']+)'\s*:/g)].map(m => m[1]!).sort()
    expect(enKeys.length).toBeGreaterThan(200)
    expect(kmKeys).toEqual(enKeys)
  })
})
