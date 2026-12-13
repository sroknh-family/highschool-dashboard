import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { upsertPayment } from '../server/services/payments.service'
import { getFinancialReport } from '../server/services/reports.service'

vi.mock('h3', () => ({
  createError: (input: { statusCode?: number, message?: string }) => {
    const err = new Error(input.message || 'Error') as Error & { statusCode?: number }
    err.statusCode = input.statusCode ?? 500
    return err
  },
}))

type TableName = 'classes' | 'students' | 'payments' | 'receipts' | 'school_settings'

function createIntegritySupabase(seed: Partial<Record<TableName, Array<Record<string, any>>>> = {}) {
  const db: Record<TableName, Array<Record<string, any>>> = {
    classes: seed.classes ? [...seed.classes] : [],
    students: seed.students ? [...seed.students] : [],
    payments: seed.payments ? [...seed.payments] : [],
    receipts: seed.receipts ? [...seed.receipts] : [],
    school_settings: seed.school_settings
      ? [...seed.school_settings]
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
  }

  class QueryBuilder {
    private table: TableName
    private op: 'select' | 'insert' | 'upsert' = 'select'
    private payload: any = null
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private orders: Array<{ col: string, ascending: boolean }> = []
    private singleMode: 'none' | 'single' | 'maybeSingle' = 'none'

    constructor(table: TableName) {
      this.table = table
    }

    select() {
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

    eq(col: string, val: unknown) {
      this.filters.push(row => row[col] === val)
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

    private execute() {
      const rows = db[this.table]
      const now = new Date().toISOString()

      if (this.op === 'insert') {
        const inserted = (this.payload as Array<Record<string, any>>).map((item) => {
          const rec = { id: item.id ?? crypto.randomUUID(), created_at: now, ...item }
          rows.push(rec)
          return rec
        })
        return Promise.resolve({
          data: this.singleMode !== 'none' ? inserted[0] ?? null : inserted,
          error: null,
        })
      }

      if (this.op === 'upsert') {
        const item = this.payload as Record<string, any>
        const idx = rows.findIndex(r => r.student_id === item.student_id && r.period === item.period)
        let saved: Record<string, any>
        if (idx >= 0) {
          saved = { ...rows[idx], ...item }
          rows[idx] = saved
        }
        else {
          saved = { id: item.id ?? crypto.randomUUID(), created_at: now, ...item }
          rows.push(saved)
        }
        return Promise.resolve({
          data: this.singleMode !== 'none' ? saved : [saved],
          error: null,
        })
      }

      const selected = rows.filter(row => this.filters.every(fn => fn(row)))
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

      if (this.singleMode !== 'none')
        return Promise.resolve({ data: selected[0] ?? null, error: null })
      return Promise.resolve({ data: selected, error: null })
    }
  }

  return {
    from: (table: TableName) => new QueryBuilder(table),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
  } as unknown as SupabaseClient
}

describe('payment timestamp preservation and report date range normalization', () => {
  const studentId = '11111111-1111-4111-8111-111111111111'
  const paymentId = '22222222-2222-4222-8222-222222222222'
  const originalPaidAt = '2026-06-10T10:00:00.000Z'

  it('preserves existing paid_at when editing metadata without changing paidAmount or paymentDate', async () => {
    const sb = createIntegritySupabase({
      students: [{ id: studentId, full_name: 'Dara', student_code: 'STU-2026-0001', class_id: null }],
      payments: [{
        id: paymentId,
        student_id: studentId,
        period: '2026-06-01',
        amount: 25,
        paid_amount: 25,
        status: 'paid',
        payment_method: 'khqr',
        paid_at: originalPaidAt,
        note: 'Initial note',
      }],
    })

    const saved = await upsertPayment(sb, {
      studentId,
      month: '2026-06',
      amount: 25,
      paidAmount: 25,
      paymentMethod: 'khqr',
      currency: 'USD',
      referenceNo: 'REF-99',
      note: 'Updated note',
    })

    expect(saved.paid_at).toBe(originalPaidAt)
    expect(saved.receipt).toBeNull()
  })

  it('updates paid_at when explicit paymentDate is supplied or paidAmount increases', async () => {
    const sb = createIntegritySupabase({
      students: [{ id: studentId, full_name: 'Dara', student_code: 'STU-2026-0001', class_id: null }],
      payments: [{
        id: paymentId,
        student_id: studentId,
        period: '2026-06-01',
        amount: 30,
        paid_amount: 10,
        status: 'partial',
        payment_method: 'cash',
        paid_at: originalPaidAt,
        note: null,
      }],
    })

    const savedWithExplicitDate = await upsertPayment(sb, {
      studentId,
      month: '2026-06',
      amount: 30,
      paidAmount: 10,
      paymentDate: '2026-06-12T12:00:00.000Z',
      paymentMethod: 'cash',
      currency: 'USD',
    })
    expect(savedWithExplicitDate.paid_at).toBe('2026-06-12T12:00:00.000Z')

    const savedWithHigherAmount = await upsertPayment(sb, {
      studentId,
      month: '2026-06',
      amount: 30,
      paidAmount: 30,
      paymentMethod: 'cash',
      currency: 'USD',
    })
    expect(savedWithHigherAmount.paid_at).not.toBe('2026-06-12T12:00:00.000Z')
    expect(savedWithHigherAmount.receipt?.amount_paid).toBe(20)
  })

  it('normalizes reversed from/to dates in getFinancialReport', async () => {
    const sb = createIntegritySupabase({
      students: [{ id: studentId, full_name: 'Dara', student_code: 'STU-2026-0001', class_id: null }],
      payments: [{
        id: paymentId,
        student_id: studentId,
        period: '2026-06-01',
        amount: 25,
        paid_amount: 25,
        currency: 'USD',
        status: 'paid',
        payment_method: 'cash',
        paid_at: originalPaidAt,
        note: null,
      }],
    })

    const report = await getFinancialReport(sb, {
      from: '2026-12-31',
      to: '2026-01-01',
    })

    expect(report.from).toBe('2026-01-01')
    expect(report.to).toBe('2026-12-31')
    expect(report.filteredRevenue).toBe(25)
    expect(report.payments).toHaveLength(1)
  })
})
