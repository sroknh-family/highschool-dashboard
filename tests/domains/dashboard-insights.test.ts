import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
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
    | 'class_schedule'
    | 'documents'
    | 'document_folders'
    | 'class_enrollment_requests'
    | 'school_settings'

interface MemoryDb {
  app_users: Array<Record<string, any>>
  classes: Array<Record<string, any>>
  students: Array<Record<string, any>>
  payments: Array<Record<string, any>>
  receipts: Array<Record<string, any>>
  announcements: Array<Record<string, any>>
  class_schedule: Array<Record<string, any>>
  documents: Array<Record<string, any>>
  document_folders: Array<Record<string, any>>
  class_enrollment_requests: Array<Record<string, any>>
  school_settings: Array<Record<string, any>>
}

function createDashboardSupabase(
  seed: Partial<MemoryDb> = {},
  opts: { missingLibraryTables?: boolean } = {},
): SupabaseClient {
  const db: MemoryDb = {
    app_users: seed.app_users ?? [],
    classes: seed.classes ?? [],
    students: seed.students ?? [],
    payments: seed.payments ?? [],
    receipts: seed.receipts ?? [],
    announcements: seed.announcements ?? [],
    class_schedule: seed.class_schedule ?? [],
    documents: seed.documents ?? [],
    document_folders: seed.document_folders ?? [],
    class_enrollment_requests: seed.class_enrollment_requests ?? [],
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

  function buildTableQuery(table: TableName) {
    if (opts.missingLibraryTables && (table === 'document_folders' || table === 'class_schedule')) {
      const missingErr = { code: '42P01', message: `relation "public.${table}" does not exist` }
      const errChain: Record<string, any> = {
        select: () => errChain,
        eq: () => errChain,
        in: () => errChain,
        order: () => errChain,
        limit: () => errChain,
        maybeSingle: async () => ({ data: null, error: missingErr }),
        then: (resolve: (val: any) => void) => resolve({ data: null, error: missingErr }),
      }
      return errChain
    }

    const filters: Array<(row: Record<string, any>) => boolean> = []
    let orderCol: string | null = null
    let orderAsc = true
    let maxRows: number | null = null

    const run = async (mode: 'many' | 'maybeSingle') => {
      let result = db[table]
        .filter(row => filters.every(fn => fn(row)))
        .map(row => ({ ...row }))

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

      if (mode === 'maybeSingle')
        return { data: result[0] ?? null, error: null }
      return { data: result, count: result.length, error: null }
    }

    const chain: Record<string, any> = {
      select: () => chain,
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
      maybeSingle: () => run('maybeSingle'),
      then: (resolve: (val: any) => void, reject?: (err: any) => void) => run('many').then(resolve, reject),
    }

    return chain
  }

  return {
    from: (table: TableName) => buildTableQuery(table),
  } as unknown as SupabaseClient
}

function getPreviousMonthKey(currentMonth: string): string {
  const [y, m] = currentMonth.split('-').map(Number)
  const d = new Date(Date.UTC(y!, m! - 2, 1))
  return d.toISOString().slice(0, 7)
}

describe('admin dashboard insights in getAdminSummary', () => {
  it('computes collection rate, MoM growth, payment method breakdown, class leaderboard, grade distribution, schedule, and library pulse', async () => {
    const currentMonth = new Date().toISOString().slice(0, 7)
    const prevMonth = getPreviousMonthKey(currentMonth)

    const supabase = createDashboardSupabase({
      app_users: [
        { id: 'u1', status: 'pending', role: 'student' },
      ],
      class_enrollment_requests: [
        { id: 'r1', status: 'pending' },
      ],
      classes: [
        {
          id: 'cls-9-chem',
          name: 'Grade 9 · Chemistry · Morning',
          subject: 'Chemistry',
          grade: 'Grade 9',
          group_name: 'Morning',
          schedule_time: 'Mon-Wed 7:00 AM',
          price: 20,
          currency: 'USD',
          active: true,
        },
        {
          id: 'cls-12-math',
          name: 'Grade 12 · Mathematic · Evening',
          subject: 'Mathematic',
          grade: 'Grade 12',
          group_name: 'Evening',
          schedule_time: 'Tue-Thu 5:30 PM',
          price: 30,
          currency: 'USD',
          active: true,
        },
        {
          id: 'cls-empty-7',
          name: 'Grade 7 · Chemistry',
          subject: 'Chemistry',
          grade: 'Grade 7',
          group_name: null,
          schedule_time: 'Sat 8:00 AM',
          price: 15,
          currency: 'USD',
          active: true,
        },
      ],
      students: [
        { id: 's1', full_name: 'Sokha', student_code: 'STU-01', active: true, class_id: 'cls-9-chem' },
        { id: 's2', full_name: 'Dara', student_code: 'STU-02', active: true, class_id: 'cls-12-math' },
        { id: 's3', full_name: 'Bora', student_code: 'STU-03', active: true, class_id: null },
      ],
      payments: [
        // Previous month total = 40
        {
          id: 'p-prev',
          student_id: 's1',
          period: `${prevMonth}-01`,
          amount: 40,
          paid_amount: 40,
          status: 'paid',
          payment_method: 'cash',
          paid_at: `${prevMonth}-05T10:00:00.000Z`,
        },
        // Current month: s1 paid 20 via KHQR, s2 paid 30 via Cash => total collected 50 / expected 50 = 100%, +25% vs prev month (40)
        {
          id: 'p-cur-1',
          student_id: 's1',
          period: `${currentMonth}-01`,
          amount: 20,
          paid_amount: 20,
          status: 'paid',
          payment_method: 'khqr',
          paid_at: `${currentMonth}-04T09:00:00.000Z`,
        },
        {
          id: 'p-cur-2',
          student_id: 's2',
          period: `${currentMonth}-01`,
          amount: 30,
          paid_amount: 30,
          status: 'paid',
          payment_method: 'cash',
          paid_at: `${currentMonth}-06T09:00:00.000Z`,
        },
      ],
      documents: [
        { id: 'd1', grade: 'Grade 9', is_public: true },
        { id: 'd2', grade: 'Grade 9', is_public: false },
        { id: 'd3', grade: 'Grade 12', is_public: true },
      ],
      document_folders: [
        { id: 'f1' },
        { id: 'f2' },
      ],
      class_schedule: [
        { id: 'sch1', weekday: 1, start_time: '07:00', end_time: '08:30', room: 'Room A' },
      ],
    })

    const summary = await getAdminSummary(supabase)

    expect(summary.pendingUserApprovals).toBe(1)
    expect(summary.pendingClassRequests).toBe(1)
    expect(summary.pendingApprovals).toBe(2)
    expect(summary.unassignedStudentsCount).toBe(1)

    expect(summary.collectionRate).toBe(100)
    expect(summary.previousMonthCollected).toBe(40)
    expect(summary.revenueGrowthPercent).toBe(25)

    expect(summary.paymentMethodBreakdown[0]).toEqual({ method: 'cash', count: 1, amount: 30 })
    expect(summary.paymentMethodBreakdown[1]).toEqual({ method: 'khqr', count: 1, amount: 20 })
    expect(summary.paymentMethodBreakdown[2]).toEqual({ method: 'bank_transfer', count: 0, amount: 0 })

    // Leaderboard includes cls-12-math ($30), cls-9-chem ($20), and cls-empty-7 ($0)
    expect(summary.classPerformance).toHaveLength(3)
    expect(summary.classPerformance[0]!.classId).toBe('cls-12-math')
    expect(summary.classPerformance[0]!.collectionRate).toBe(100)
    expect(summary.classPerformance[2]!.classId).toBe('cls-empty-7')
    expect(summary.classPerformance[2]!.studentCount).toBe(0)

    const grade9 = summary.gradeDistribution.find(g => g.grade === 'Grade 9')
    const unassigned = summary.gradeDistribution.find(g => g.grade === 'Unassigned')
    expect(grade9).toEqual({
      grade: 'Grade 9',
      studentCount: 1,
      documentCount: 2,
      monthlyExpected: 20,
    })
    expect(unassigned).toEqual({
      grade: 'Unassigned',
      studentCount: 1,
      documentCount: 0,
      monthlyExpected: 0,
    })

    expect(summary.weeklySchedule).toHaveLength(1)
    expect(summary.weeklySchedule[0]!.room).toBe('Room A')
    expect(summary.libraryPulse).toEqual({
      totalDocuments: 3,
      publicDocuments: 2,
      totalFolders: 2,
    })
  })

  it('degrades gracefully when schedule and document_folders tables are missing', async () => {
    const supabase = createDashboardSupabase(
      {
        documents: [{ id: 'd1', grade: 'Grade 10', is_public: false }],
      },
      { missingLibraryTables: true },
    )

    const summary = await getAdminSummary(supabase)

    expect(summary.weeklySchedule).toEqual([])
    expect(summary.libraryPulse).toEqual({
      totalDocuments: 1,
      publicDocuments: 0,
      totalFolders: 0,
    })
    expect(summary.gradeDistribution).toHaveLength(6)
    expect(summary.gradeDistribution.find(g => g.grade === 'Grade 10')?.documentCount).toBe(1)
  })
})
