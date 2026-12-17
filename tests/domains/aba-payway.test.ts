import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import {
  createStudentPayWayCheckout,
  verifyAndSettlePayWayTransaction,
} from '../../server/services/payway.service'
import {
  buildPayWayCheckHashInput,
  buildPayWayPurchaseHashInput,
  formatPayWayAmount,
  formatPayWayReqTime,
  generatePayWayTranId,
  hmacSha512Base64,
  normalizePayWayInvoiceCurrency,
  resolvePayWayEndpoints,
  utf8ToBase64,
  verifyPayWayWebhookSignature,
} from '../../server/utils/abaPayway'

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
    | 'payway_transactions'
    | 'school_settings'

function createPayWayMockSupabase(
  seed: Partial<Record<TableName, Array<Record<string, any>>>> = {},
  opts: { failNextPaymentsUpsert?: boolean } = {},
) {
  let failUpsert = Boolean(opts.failNextPaymentsUpsert)
  const db: Record<TableName, Array<Record<string, any>>> = {
    app_users: seed.app_users ? [...seed.app_users] : [],
    classes: seed.classes ? [...seed.classes] : [],
    students: seed.students ? [...seed.students] : [],
    student_classes: seed.student_classes ? [...seed.student_classes] : [],
    payments: seed.payments ? [...seed.payments] : [],
    receipts: seed.receipts ? [...seed.receipts] : [],
    payway_transactions: seed.payway_transactions ? [...seed.payway_transactions] : [],
    school_settings: seed.school_settings
      ? [...seed.school_settings]
      : [{
          id: 'default',
          school_name: 'Class Manager',
          teacher_name: 'Teacher Demo',
          default_currency: 'USD',
          exchange_rate_khr: 4100,
          default_language: 'en',
          default_due_day: 5,
          payment_methods: ['cash', 'bank_transfer', 'khqr'],
          academic_year: '2026-2027',
        }],
  }

  class MockQueryBuilder implements PromiseLike<{ data: any, count: number | null, error: any }> {
    private table: TableName
    private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
    private payload: any = null
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private orders: Array<{ col: string, ascending: boolean }> = []
    private limitCount: number | null = null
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

    is(col: string, val: unknown) {
      this.filters.push(row => (row[col] ?? null) === val)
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
        if (this.table === 'payments' && failUpsert) {
          failUpsert = false
          return Promise.resolve({
            data: null,
            count: null,
            error: { code: '500', message: 'Transient ledger outage' },
          })
        }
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
        const removed: Array<Record<string, any>> = []
        const kept: Array<Record<string, any>> = []
        for (const row of rows) {
          if (matches(row))
            removed.push({ ...row })
          else
            kept.push(row)
        }
        db[this.table] = kept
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
          createSignedUrl: async () => ({ data: { signedUrl: 'https://signed.local/qr.png' }, error: null }),
        }),
      },
    } as unknown as SupabaseClient,
  }
}

const TEST_PAYWAY_CFG = {
  merchantId: 'test_merchant',
  apiKey: 'test_api_key_secret_for_unit_tests',
  apiUrl: 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase',
  appUrl: 'https://app.example.com',
}

describe('aba payway crypto & helpers', () => {
  it('encodes UTF-8 strings (including Khmer), formats req_time/amounts, and builds valid transaction IDs', () => {
    const encoded = utf8ToBase64('ថ្នាក់គីមីវិទ្យា')
    expect(encoded).toBeTruthy()
    expect(utf8ToBase64('Chemistry')).toBe('Q2hlbWlzdHJ5')

    expect(formatPayWayReqTime(new Date('2026-12-15T16:05:09Z'))).toBe('20261215160509')
    expect(formatPayWayAmount(12.5, 'USD')).toBe('12.50')
    expect(formatPayWayAmount(50000, 'KHR')).toBe('50000')
    expect(normalizePayWayInvoiceCurrency('reil')).toBe('KHR')
    expect(normalizePayWayInvoiceCurrency('USD')).toBe('USD')

    const tranId = generatePayWayTranId()
    expect(tranId.length).toBeGreaterThanOrEqual(8)
    expect(tranId.length).toBeLessThanOrEqual(20)
    expect(tranId).toMatch(/^[A-Z0-9]+$/)
  })

  it('builds exact purchase/check hash strings and verifies HMAC-SHA512 webhook signatures', async () => {
    const b4 = buildPayWayPurchaseHashInput({
      req_time: '20261215160509',
      merchant_id: 'test_merchant',
      tran_id: 'PW123456',
      amount: '15.00',
      items: 'W10=',
      firstname: 'Sokha',
      lastname: 'Demo',
      phone: '012345678',
      type: 'purchase',
      payment_option: 'abapay_khqr_deeplink',
      return_url: 'aHR0cHM6Ly9hcHAuZXhhbXBsZS5jb20=',
      continue_success_url: 'https://app.example.com/student',
      currency: 'USD',
      lifetime: '15',
    })
    expect(b4).toBe('20261215160509test_merchantPW12345615.00W10=SokhaDemo012345678purchaseabapay_khqr_deeplinkaHR0cHM6Ly9hcHAuZXhhbXBsZS5jb20=https://app.example.com/studentUSD15')
    expect(buildPayWayCheckHashInput('20261215160509', 'test_merchant', 'PW123456')).toBe('20261215160509test_merchantPW123456')

    const body = JSON.stringify({ tran_id: 'PW123456', status: '0' })
    const sig = await hmacSha512Base64(TEST_PAYWAY_CFG.apiKey, body)
    expect(await verifyPayWayWebhookSignature(body, sig, TEST_PAYWAY_CFG.apiKey)).toBe(true)
    expect(await verifyPayWayWebhookSignature(body, 'tampered', TEST_PAYWAY_CFG.apiKey)).toBe(false)

    expect(resolvePayWayEndpoints()).toEqual({
      purchaseUrl: 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase',
      checkTransactionUrl: 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/check-transaction-2',
      isSandbox: true,
    })
    expect(resolvePayWayEndpoints('https://checkout.payway.com.kh/api/payment-gateway/v1/payments/purchase')).toEqual({
      purchaseUrl: 'https://checkout.payway.com.kh/api/payment-gateway/v1/payments/purchase',
      checkTransactionUrl: 'https://checkout.payway.com.kh/api/payment-gateway/v1/payments/check-transaction-2',
      isSandbox: false,
    })
  })
})

describe('aba payway checkout and atomic settlement service', () => {
  it('creates checkout QR, reuses active pending QR, enforces bounds, and settles idempotently under race', async () => {
    const stuUserId = crypto.randomUUID()
    const otherUserId = crypto.randomUUID()
    const stuId = crypto.randomUUID()
    const chemId = crypto.randomUUID()

    const { client, db } = createPayWayMockSupabase({
      app_users: [
        { id: stuUserId, telegram_id: 2001, name: 'Sokha Chan', role: 'student', status: 'approved' },
        { id: otherUserId, telegram_id: 2002, name: 'Other Student', role: 'student', status: 'approved' },
      ],
      classes: [
        { id: chemId, subject: 'Chemistry', grade: 'Grade 12', teacher_name: 'Teacher', schedule_time: 'Mon', price: 25, currency: 'USD', active: true },
      ],
      students: [
        { id: stuId, full_name: 'Sokha Chan', student_code: 'STU-2026-0001', contact: '012345678', active: true, app_user_id: stuUserId, class_id: chemId },
      ],
      student_classes: [
        { student_id: stuId, class_id: chemId, enrolled_at: '2026-01-01T00:00:00Z' },
      ],
    })

    let purchaseCalls = 0
    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url)
      if (target.includes('/payments/purchase')) {
        purchaseCalls++
        const body = init?.body as FormData
        const tranId = String(body.get('tran_id'))
        expect(body.get('currency')).toBe('USD')
        expect(body.get('amount')).toBe('25.00')
        return new Response(JSON.stringify({
          qrString: `000201010212${tranId}`,
          qrImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
          abapay_deeplink: `abamobilebank://ababank.com?tran=${tranId}`,
          status: { code: '00', message: 'Success!', tran_id: tranId },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      // First status call returns ABA code 6 (unpaid/not yet settled)
      return new Response(JSON.stringify({ status: { code: 6, message: 'tran_id not found' } }), { status: 200 })
    }) as unknown as typeof fetch

    const first = await createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, stuUserId, {}, mockFetch)
    expect(first.chargedAmount).toBe(25)
    expect(first.chargedCurrency).toBe('USD')
    expect(first.qrImage).toContain('data:image/png;base64')
    expect(first.abapayDeeplink).toContain('abamobilebank://')
    expect(purchaseCalls).toBe(1)

    // Reusing pending checkout does not call PayWay purchase again
    const reused = await createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, stuUserId, {}, mockFetch)
    expect(reused.tranId).toBe(first.tranId)
    expect(purchaseCalls).toBe(1)

    // Overpayment rejected cleanly
    await expect(createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, stuUserId, { amount: 30 }, mockFetch))
      .rejects
      .toMatchObject({ statusCode: 400 })

    // Another student cannot poll this student's tranId
    await expect(verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, first.tranId, {
      appUserId: otherUserId,
      fetchImpl: mockFetch,
    })).rejects.toMatchObject({ statusCode: 403 })

    // Pending (code 6) check leaves transaction pending
    const pendingRes = await verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, first.tranId, {
      appUserId: stuUserId,
      fetchImpl: mockFetch,
    })
    expect(pendingRes.settledNow).toBe(false)
    expect(pendingRes.dto.status).toBe('pending')

    // Now simulate simultaneous webhook + polling arrival after payment approval
    const approvedFetch = vi.fn(async () => new Response(JSON.stringify({
      data: {
        payment_status: 'APPROVED',
        payment_status_code: 0,
        total_amount: 25,
        payment_currency: 'USD',
        apv: 'APV9988',
        bank_ref: 'FT123456',
        transaction_date: '2026-12-15 23:10:00',
      },
      status: { code: '00', message: 'Success!' },
    }), { status: 200 })) as unknown as typeof fetch

    const [resA, resB] = await Promise.all([
      verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, first.tranId, { fetchImpl: approvedFetch }),
      verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, first.tranId, { appUserId: stuUserId, fetchImpl: approvedFetch }),
    ])

    expect([resA.settledNow, resB.settledNow].filter(Boolean)).toHaveLength(1)
    expect(db.payments).toHaveLength(1)
    expect(db.payments[0]!.paid_amount).toBe(25)
    expect(db.payments[0]!.status).toBe('paid')
    expect(db.payments[0]!.payment_method).toBe('khqr')
    expect(db.receipts).toHaveLength(1)
    expect(db.payway_transactions[0]!.apv).toBe('APV9988')
  })

  it('auto-converts KHR tuition to USD when ABA rejects KHR with code 12 and blocks tampered amounts', async () => {
    const stuUserId = crypto.randomUUID()
    const stuId = crypto.randomUUID()
    const mathId = crypto.randomUUID()

    const { client, db } = createPayWayMockSupabase({
      app_users: [
        { id: stuUserId, telegram_id: 3001, name: 'Dara Khmer', role: 'student', status: 'approved' },
      ],
      classes: [
        { id: mathId, subject: 'Mathematic', grade: 'Grade 9', teacher_name: 'Teacher', schedule_time: 'Tue', price: 41000, currency: 'KHR', active: true },
      ],
      students: [
        { id: stuId, full_name: 'Dara Khmer', active: true, app_user_id: stuUserId, class_id: mathId },
      ],
      student_classes: [
        { student_id: stuId, class_id: mathId, enrolled_at: '2026-01-01T00:00:00Z' },
      ],
    })

    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url)
      if (target.includes('/payments/purchase')) {
        const body = init?.body as FormData
        const currency = String(body.get('currency'))
        const tranId = String(body.get('tran_id'))
        if (currency === 'KHR') {
          return new Response(JSON.stringify({
            status: { code: 12, message: 'Payment currency is not allowed.' },
          }), { status: 403 })
        }
        expect(currency).toBe('USD')
        expect(body.get('amount')).toBe('10.00')
        return new Response(JSON.stringify({
          qrString: `000201${tranId}`,
          qrImage: 'data:image/png;base64,AQID',
          abapay_deeplink: `abamobilebank://pay?t=${tranId}`,
          status: { code: '00', message: 'Success!' },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        status: { code: '00', message: 'Success!' },
        data: {
          payment_status: 'APPROVED',
          payment_status_code: 0,
          total_amount: 10,
          payment_currency: 'USD',
          apv: 'KHRUSD10',
        },
      }), { status: 200 })
    }) as unknown as typeof fetch

    const checkout = await createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, stuUserId, {}, mockFetch)
    expect(checkout.invoiceAmount).toBe(41000)
    expect(checkout.invoiceCurrency).toBe('KHR')
    expect(checkout.chargedAmount).toBe(10)
    expect(checkout.chargedCurrency).toBe('USD')
    expect(checkout.exchangeRateApplied).toBe(4100)

    // Mismatched amount from tampered gateway response must be rejected
    const badAmountFetch = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success!' },
      data: { payment_status: 'APPROVED', payment_status_code: 0, total_amount: 1, payment_currency: 'USD' },
    }), { status: 200 })) as unknown as typeof fetch

    await expect(verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, checkout.tranId, {
      fetchImpl: badAmountFetch,
    })).rejects.toMatchObject({ statusCode: 400 })

    // Valid amount settles original 41,000 KHR invoice cleanly
    const settled = await verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, checkout.tranId, {
      appUserId: stuUserId,
      fetchImpl: mockFetch,
    })
    expect(settled.settledNow).toBe(true)
    expect(settled.dto.status).toBe('approved')
    expect(db.payments[0]!.paid_amount).toBe(41000)
    expect(db.payments[0]!.currency).toBe('KHR')
    expect(db.receipts[0]!.amount_paid).toBe(41000)
  })

  it('blocks zero-amount, root-error, tran_id mismatch, rounding arbitrage, out-of-range months, and recovers from ledger failures', async () => {
    const activeUserId = crypto.randomUUID()
    const inactiveUserId = crypto.randomUUID()
    const unenrolledUserId = crypto.randomUUID()
    const activeStuId = crypto.randomUUID()
    const inactiveStuId = crypto.randomUUID()
    const unenrolledStuId = crypto.randomUUID()
    const khrClassId = crypto.randomUUID()

    const { client, db } = createPayWayMockSupabase({
      app_users: [
        { id: activeUserId, telegram_id: 4001, name: 'Active Stu', role: 'student', status: 'approved' },
        { id: inactiveUserId, telegram_id: 4002, name: 'Inactive Stu', role: 'student', status: 'approved' },
        { id: unenrolledUserId, telegram_id: 4003, name: 'No Class', role: 'student', status: 'approved' },
      ],
      classes: [
        { id: khrClassId, subject: 'Chemistry', grade: 'Grade 10', teacher_name: 'Teacher', schedule_time: 'Wed', price: 41000, currency: 'KHR', active: true },
      ],
      students: [
        { id: activeStuId, full_name: 'Active Stu', active: true, app_user_id: activeUserId, class_id: khrClassId },
        { id: inactiveStuId, full_name: 'Inactive Stu', active: false, app_user_id: inactiveUserId, class_id: khrClassId },
        { id: unenrolledStuId, full_name: 'No Class', active: true, app_user_id: unenrolledUserId, class_id: null },
      ],
      student_classes: [
        { student_id: activeStuId, class_id: khrClassId, enrolled_at: '2026-01-01T00:00:00Z' },
        { student_id: inactiveStuId, class_id: khrClassId, enrolled_at: '2026-01-01T00:00:00Z' },
      ],
    }, { failNextPaymentsUpsert: true })

    // 1. Inactive & unenrolled students blocked
    await expect(createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, inactiveUserId, {}))
      .rejects
      .toMatchObject({ statusCode: 403 })
    await expect(createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, unenrolledUserId, {}))
      .rejects
      .toMatchObject({ statusCode: 400 })

    // 2. Out-of-range months blocked
    await expect(createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, activeUserId, { month: '1999-01' }))
      .rejects
      .toMatchObject({ statusCode: 400 })
    await expect(createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, activeUserId, { month: '2099-12' }))
      .rejects
      .toMatchObject({ statusCode: 400 })

    // 3. Micro-partial KHR rounding attack rejected (< 4,000 KHR partial)
    await expect(createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, activeUserId, { amount: 61 }))
      .rejects
      .toMatchObject({ statusCode: 400 })

    // 4. Valid partial KHR (5,000 KHR at 4100 = 1.2195 -> $1.22 ceiling)
    const partialCheckoutFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const fd = init?.body as FormData
      if (String(fd.get('currency')) === 'KHR') {
        return new Response(JSON.stringify({ status: { code: 12, message: 'Payment currency is not allowed.' } }), { status: 403 })
      }
      expect(fd.get('amount')).toBe('1.22')
      const tid = String(fd.get('tran_id'))
      return new Response(JSON.stringify({
        qrString: `000201${tid}`,
        qrImage: 'data:image/png;base64,AQID',
        status: { code: '00', message: 'Success!' },
      }), { status: 200 })
    }) as unknown as typeof fetch

    const partial = await createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, activeUserId, { amount: 5000 }, partialCheckoutFetch)
    expect(partial.chargedAmount).toBe(1.22)
    expect(partial.chargedCurrency).toBe('USD')

    // 5. Zero-amount check bypass attempt MUST fail with 400
    const zeroAmountFetch = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success!' },
      data: { payment_status: 'APPROVED', payment_status_code: 0, total_amount: 0, payment_currency: 'USD' },
    }), { status: 200 })) as unknown as typeof fetch

    await expect(verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, partial.tranId, {
      fetchImpl: zeroAmountFetch,
    })).rejects.toMatchObject({ statusCode: 400 })

    // 6. Non-00 root status code with forged APPROVED body MUST fail with 502
    const badRootCodeFetch = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '05', message: 'Signature invalid' },
      data: { payment_status: 'APPROVED', payment_status_code: 0, total_amount: 1.22, payment_currency: 'USD' },
    }), { status: 200 })) as unknown as typeof fetch

    await expect(verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, partial.tranId, {
      fetchImpl: badRootCodeFetch,
    })).rejects.toMatchObject({ statusCode: 502 })

    // 7. Mismatched transaction_id MUST fail with 502
    const mismatchTranFetch = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success!' },
      data: { transaction_id: 'OTHERTRAN123', payment_status: 'APPROVED', payment_status_code: 0, total_amount: 1.22, payment_currency: 'USD' },
    }), { status: 200 })) as unknown as typeof fetch

    await expect(verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, partial.tranId, {
      fetchImpl: mismatchTranFetch,
    })).rejects.toMatchObject({ statusCode: 502 })

    // 8. Transient ledger error rolls back settled_at = null so retry settles cleanly
    const validApprovedFetch = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success!' },
      data: {
        transaction_id: partial.tranId,
        payment_status: 'APPROVED',
        payment_status_code: 0,
        total_amount: 1.22,
        payment_currency: 'USD',
        apv: 'ROLLBACK1',
      },
    }), { status: 200 })) as unknown as typeof fetch

    await expect(verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, partial.tranId, {
      fetchImpl: validApprovedFetch,
    })).rejects.toMatchObject({ statusCode: 500 })

    expect(db.payway_transactions[0]!.status).toBe('pending')
    expect(db.payway_transactions[0]!.settled_at).toBeNull()
    expect(db.payments).toHaveLength(0)

    const retry = await verifyAndSettlePayWayTransaction(client, TEST_PAYWAY_CFG, partial.tranId, {
      fetchImpl: validApprovedFetch,
    })
    expect(retry.settledNow).toBe(true)
    expect(retry.dto.status).toBe('approved')
    expect(db.payments[0]!.paid_amount).toBe(5000)
    expect(db.payments[0]!.status).toBe('partial')
    expect(db.receipts).toHaveLength(1)
  })

  it('prevents accidental double-payment on reopen, supersedes stale QRs, and preserves invoice fee', async () => {
    const stuUserId = crypto.randomUUID()
    const stuId = crypto.randomUUID()
    const physId = crypto.randomUUID()
    const currentMonth = new Date().toISOString().slice(0, 7)

    const { client, db } = createPayWayMockSupabase({
      app_users: [
        { id: stuUserId, telegram_id: 5001, name: 'Vanna Sok', role: 'student', status: 'approved' },
      ],
      classes: [
        { id: physId, subject: 'Chemistry', grade: 'Grade 11', teacher_name: 'Teacher', schedule_time: 'Thu', price: 20, currency: 'USD', active: true },
      ],
      students: [
        { id: stuId, full_name: 'Vanna Sok', active: true, app_user_id: stuUserId, class_id: physId },
      ],
      student_classes: [
        { student_id: stuId, class_id: physId, enrolled_at: '2026-01-01T00:00:00Z' },
      ],
      payments: [
        {
          id: crypto.randomUUID(),
          student_id: stuId,
          period: `${currentMonth}-01`,
          amount: 20,
          paid_amount: 10,
          currency: 'USD',
          status: 'partial',
          payment_method: 'cash',
          paid_at: `${currentMonth}-02T00:00:00Z`,
        },
      ],
    })

    let purchaseCalls = 0
    let markQrPaid = false

    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url)
      if (target.includes('/payments/purchase')) {
        purchaseCalls++
        const fd = init?.body as FormData
        const tid = String(fd.get('tran_id'))
        return new Response(JSON.stringify({
          qrString: `000201${tid}`,
          qrImage: 'data:image/png;base64,AQID',
          status: { code: '00', message: 'Success!' },
        }), { status: 200 })
      }
      if (!markQrPaid) {
        return new Response(JSON.stringify({ status: { code: 6, message: 'tran_id not found' } }), { status: 200 })
      }
      return new Response(JSON.stringify({
        status: { code: '00', message: 'Success!' },
        data: {
          payment_status: 'APPROVED',
          payment_status_code: 0,
          total_amount: 20,
          payment_currency: 'USD',
          apv: 'DBLCHK1',
        },
      }), { status: 200 })
    }) as unknown as typeof fetch

    // 1. Create a stale full-remaining ($10) QR, then supersede it with a $5 partial QR
    const firstQr = await createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, stuUserId, { amount: 10 }, mockFetch)
    const partialQr = await createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, stuUserId, { amount: 5, forceNew: true }, mockFetch)
    expect(purchaseCalls).toBe(2)
    expect(db.payway_transactions.find(r => r.tran_id === firstQr.tranId)?.status).toBe('cancelled')
    expect(db.payway_transactions.find(r => r.tran_id === partialQr.tranId)?.status).toBe('pending')

    // 2. Simulate user paying a $20 QR directly at bank while webhook hasn't arrived yet,
    //    then reopening checkout (must settle the pending QR instead of creating a new one!)
    db.payway_transactions[1]!.status = 'cancelled'
    const twentyTranId = 'PWALREADYPAID20'
    db.payway_transactions.push({
      id: crypto.randomUUID(),
      tran_id: twentyTranId,
      student_id: stuId,
      app_user_id: stuUserId,
      period: `${currentMonth}-01`,
      invoice_amount: 20,
      invoice_currency: 'USD',
      charged_amount: 20,
      charged_currency: 'USD',
      payment_option: 'abapay_khqr_deeplink',
      status: 'pending',
      qr_string: '000201PAID',
      qr_image: 'data:image/png;base64,AQID',
      abapay_deeplink: null,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      settled_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })

    markQrPaid = true
    let notifiedReceipt: string | null = null
    const reopened = await createStudentPayWayCheckout(client, TEST_PAYWAY_CFG, stuUserId, { forceNew: true }, mockFetch, {
      onSettled: (ctx) => {
        notifiedReceipt = ctx.receiptNumber
      },
    })

    expect(purchaseCalls).toBe(2) // Did NOT generate a new QR!
    expect(reopened.status).toBe('approved')
    expect(reopened.tranId).toBe(twentyTranId)
    expect(reopened.receiptNumber).toBeTruthy()
    expect(notifiedReceipt).toBe(reopened.receiptNumber)

    // 3. Overlapping cash ($10) + QR ($20) keeps official tuition fee at $20 while recording $30 paid
    expect(db.payments[0]!.amount).toBe(20)
    expect(db.payments[0]!.paid_amount).toBe(30)
  })
})
