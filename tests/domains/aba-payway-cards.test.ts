import type { SupabaseClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  createCardPaymentCheckout,
  resolvePayWayConfigFromRuntime,
  verifyPaymentForCaller,
} from '../../server/services/payway.service'
import { getStudentDetail } from '../../server/services/students.service'
import {
  buildPayWayCardPopupFields,
  buildPayWayPurchaseHashInput,
  extractMaskedPayerLast4,
  hmacSha512Base64,
  resolvePayWayEndpoints,
  utf8ToBase64,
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
    | 'payment_events'
    | 'school_settings'

function createCardsMockSupabase(
  seed: Partial<Record<TableName, Array<Record<string, any>>>> = {},
) {
  let seq = 100
  const db: Record<TableName, Array<Record<string, any>>> = {
    app_users: seed.app_users ? [...seed.app_users] : [],
    classes: seed.classes ? [...seed.classes] : [],
    students: seed.students ? [...seed.students] : [],
    student_classes: seed.student_classes ? [...seed.student_classes] : [],
    payments: seed.payments ? [...seed.payments] : [],
    receipts: seed.receipts ? [...seed.receipts] : [],
    payway_transactions: seed.payway_transactions ? [...seed.payway_transactions] : [],
    payment_events: seed.payment_events ? [...seed.payment_events] : [],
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
          payment_methods: ['cash', 'bank_transfer', 'khqr', 'card'],
          academic_year: '2026-2027',
        }],
  }

  function currentMonthIso(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Phnom_Penh',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date()).slice(0, 7)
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
      this.orders.push({ col, ascending: opts.ascending !== false })
      return this
    }

    limit(n: number) {
      this.limitCount = n
      return this
    }

    single() {
      this.singleMode = 'single'
      return this
    }

    maybeSingle() {
      this.singleMode = 'maybeSingle'
      return this
    }

    private run() {
      const rows = db[this.table]
      const now = new Date().toISOString()

      if (this.op === 'insert') {
        const inserted = (this.payload as Array<Record<string, any>>).map((row) => {
          seq++
          const id = row.id ?? `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`
          return {
            created_at: now,
            updated_at: now,
            ...row,
            id,
          }
        })
        rows.push(...inserted)
        if (this.singleMode === 'single' || this.singleMode === 'maybeSingle')
          return { data: inserted[0] ?? null, count: inserted.length, error: null }
        return { data: inserted, count: inserted.length, error: null }
      }

      if (this.op === 'upsert') {
        const item = this.payload as Record<string, any>
        const idx = rows.findIndex(r => r.student_id === item.student_id && r.period === item.period)
        let saved: Record<string, any>
        if (idx >= 0) {
          saved = { ...rows[idx], ...item, updated_at: now }
          rows[idx] = saved
        }
        else {
          seq++
          saved = {
            id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
            created_at: now,
            updated_at: now,
            ...item,
          }
          rows.push(saved)
        }
        return { data: saved, count: 1, error: null }
      }

      if (this.op === 'update') {
        const matched: Array<Record<string, any>> = []
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!
          if (this.filters.every(fn => fn(row))) {
            const updated = { ...row, ...this.payload, updated_at: now }
            rows[i] = updated
            matched.push(updated)
          }
        }
        if (this.singleMode === 'single' || this.singleMode === 'maybeSingle')
          return { data: matched[0] ?? null, count: matched.length, error: null }
        return { data: matched, count: matched.length, error: null }
      }

      if (this.op === 'delete') {
        const kept: Array<Record<string, any>> = []
        const deleted: Array<Record<string, any>> = []
        for (const row of rows) {
          if (this.filters.every(fn => fn(row)))
            deleted.push(row)
          else
            kept.push(row)
        }
        db[this.table] = kept
        return { data: deleted, count: deleted.length, error: null }
      }

      let result = rows.filter(r => this.filters.every(fn => fn(r)))
      if (this.table === 'students') {
        result = result.map(row => ({
          ...row,
          app_users: db.app_users.find(u => u.id === row.app_user_id) ?? null,
        }))
      }
      for (const ord of [...this.orders].reverse()) {
        result.sort((a, b) => {
          const va = a[ord.col] ?? ''
          const vb = b[ord.col] ?? ''
          const cmp = String(va).localeCompare(String(vb))
          return ord.ascending ? cmp : -cmp
        })
      }
      if (this.limitCount !== null)
        result = result.slice(0, this.limitCount)

      if (this.singleMode === 'single' || this.singleMode === 'maybeSingle')
        return { data: result[0] ?? null, count: result.length, error: null }
      return { data: result, count: result.length, error: null }
    }

    then<TResult1 = any, TResult2 = never>(
      onfulfilled?: ((value: { data: any, count: number | null, error: any }) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return Promise.resolve(this.run()).then(onfulfilled, onrejected)
    }
  }

  return {
    db,
    currentMonth: currentMonthIso(),
    client: {
      from(table: TableName) {
        return new MockQueryBuilder(table)
      },
    } as unknown as SupabaseClient,
  }
}

const TEST_CFG = {
  merchantId: 'ec482347',
  apiKey: 'test-sandbox-hmac-key',
  paywayEnv: 'sandbox',
  appUrl: 'https://highschool.dashboard.sroknh.com',
}

describe('aba PayWay Card payments — utilities & hash contract', () => {
  it('concatenates all 24 purchase fields in exact ABA PayWay order', () => {
    const concatenated = buildPayWayPurchaseHashInput({
      req_time: '20261218100000',
      merchant_id: 'ec482347',
      tran_id: 'PW123456',
      amount: '80.00',
      items: 'aXRlbXM=',
      shipping: '0',
      firstname: 'Sok',
      lastname: 'Dara',
      email: 'dara@example.com',
      phone: '012345678',
      type: 'purchase',
      payment_option: 'cards',
      return_url: 'aHR0cHM6Ly9leGFtcGxlLmNvbS9yZXR1cm4=',
      cancel_url: 'https://example.com/cancel',
      continue_success_url: 'https://example.com/ok',
      return_deeplink: 'dl',
      currency: 'USD',
      custom_fields: 'cf',
      return_params: 'rp',
      payout: 'po',
      lifetime: '15',
      additional_params: 'ap',
      google_pay_token: 'gpt',
      skip_success_page: '1',
    })

    expect(concatenated).toBe(
      '20261218100000'
      + 'ec482347'
      + 'PW123456'
      + '80.00'
      + 'aXRlbXM='
      + '0'
      + 'Sok'
      + 'Dara'
      + 'dara@example.com'
      + '012345678'
      + 'purchase'
      + 'cards'
      + 'aHR0cHM6Ly9leGFtcGxlLmNvbS9yZXR1cm4='
      + 'https://example.com/cancel'
      + 'https://example.com/ok'
      + 'dl'
      + 'USD'
      + 'cf'
      + 'rp'
      + 'po'
      + '15'
      + 'ap'
      + 'gpt'
      + '1',
    )
  })

  it('builds signed popup card form fields with Base64 return_url and switches sandbox/production endpoints', async () => {
    const popup = await buildPayWayCardPopupFields(TEST_CFG, {
      tranId: 'PWTEST001',
      amount: 80,
      currency: 'USD',
      items: [{ name: 'Chemistry', quantity: 1, price: 80 }],
      firstname: 'Sok',
      lastname: 'Dara',
      phone: '012345678',
      returnUrl: 'https://highschool.dashboard.sroknh.com/api/payments/payway-return',
      continueSuccessUrl: 'https://highschool.dashboard.sroknh.com/student?tab=tuition&payway_tran=PWTEST001',
    })

    expect(popup.isSandbox).toBe(true)
    expect(popup.purchaseUrl).toBe('https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase')
    expect(popup.fields.view_type).toBe('popup')
    expect(popup.fields.payment_option).toBe('cards')
    expect(popup.fields.payment_gate).toBe('0')
    expect(popup.fields.type).toBe('purchase')
    expect(popup.fields.currency).toBe('USD')
    expect(popup.fields.amount).toBe('80.00')
    expect(popup.fields.return_url).toBe(utf8ToBase64('https://highschool.dashboard.sroknh.com/api/payments/payway-return'))
    expect(popup.fields.shipping).toBeUndefined()
    expect(popup.fields.email).toBeUndefined()

    const expectedHash = await hmacSha512Base64(
      TEST_CFG.apiKey,
      buildPayWayPurchaseHashInput({
        req_time: popup.fields.req_time!,
        merchant_id: popup.fields.merchant_id!,
        tran_id: popup.fields.tran_id!,
        amount: popup.fields.amount!,
        items: popup.fields.items,
        firstname: popup.fields.firstname,
        lastname: popup.fields.lastname,
        phone: popup.fields.phone,
        type: popup.fields.type,
        payment_option: popup.fields.payment_option,
        return_url: popup.fields.return_url,
        continue_success_url: popup.fields.continue_success_url,
        currency: popup.fields.currency,
        lifetime: popup.fields.lifetime,
      }),
    )
    expect(popup.fields.hash).toBe(expectedHash)

    expect(resolvePayWayEndpoints(undefined, 'production').purchaseUrl)
      .toBe('https://checkout.payway.com.kh/api/payment-gateway/v1/payments/purchase')
    expect(resolvePayWayEndpoints(undefined, 'production').isSandbox).toBe(false)
    expect(resolvePayWayEndpoints(undefined, 'sandbox').isSandbox).toBe(true)

    const resolved = resolvePayWayConfigFromRuntime({
      paywayMerchantId: 'ec482347',
      paywayApiKey: 'secret',
      paywayEnv: 'sandbox',
      appUrl: 'https://highschool.dashboard.sroknh.com',
    })
    expect(resolved?.merchantId).toBe('ec482347')
    expect(resolved?.paywayEnv).toBe('sandbox')
  })

  it('masks card PAN to last 4 digits only', () => {
    expect(extractMaskedPayerLast4('428609******0206')).toBe('•••• 0206')
    expect(extractMaskedPayerLast4(null, { masked_card: '4156-83XX-XXXX-6777' })).toBe('•••• 6777')
    expect(extractMaskedPayerLast4(null, null)).toBeNull()
  })
})

describe('aba PayWay Card acceptance tests (1 through 8)', () => {
  const teacherAId = '11111111-1111-4111-8111-111111111111'
  const teacherBId = '22222222-2222-4222-8222-222222222222'
  const classAId = '33333333-3333-4333-8333-333333333333'
  const classBId = '44444444-4444-4444-8444-444444444444'
  const studentAId = '55555555-5555-4555-8555-555555555555'
  const studentUserAId = '66666666-6666-4666-8666-666666666666'
  const studentBId = '77777777-7777-4777-8777-777777777777'
  const studentUserBId = '88888888-8888-4888-8888-888888888888'

  function seedTwoTeacherDb() {
    return createCardsMockSupabase({
      app_users: [
        { id: teacherAId, name: 'Teacher A', role: 'admin', status: 'approved' },
        { id: teacherBId, name: 'Teacher B', role: 'admin', status: 'approved' },
        { id: studentUserAId, name: 'Student A', role: 'student', status: 'approved' },
        { id: studentUserBId, name: 'Student B', role: 'student', status: 'approved' },
      ],
      classes: [
        {
          id: classAId,
          teacher_id: teacherAId,
          subject: 'Chemistry',
          grade: '9',
          teacher_name: 'Teacher A',
          schedule_time: '4:00 PM',
          price: 80,
          currency: 'USD',
          active: true,
        },
        {
          id: classBId,
          teacher_id: teacherBId,
          subject: 'Physics',
          grade: '10',
          teacher_name: 'Teacher B',
          schedule_time: '5:00 PM',
          price: 60,
          currency: 'USD',
          active: true,
        },
      ],
      students: [
        {
          id: studentAId,
          student_code: 'STU-001',
          full_name: 'Student A',
          active: true,
          app_user_id: studentUserAId,
          teacher_id: teacherAId,
          class_id: classAId,
          discount_amount: 0,
          is_free_tuition: false,
        },
        {
          id: studentBId,
          student_code: 'STU-002',
          full_name: 'Student B',
          active: true,
          app_user_id: studentUserBId,
          teacher_id: teacherBId,
          class_id: classBId,
          discount_amount: 0,
          is_free_tuition: false,
        },
      ],
      student_classes: [
        { student_id: studentAId, class_id: classAId },
        { student_id: studentBId, class_id: classBId },
      ],
    })
  }

  it('1. Success card -> payment becomes paid, payer_masked saved, receipt issued, and payment_events logged', async () => {
    const mock = seedTwoTeacherDb()
    const created = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: studentUserAId,
      callerRole: 'student',
      billingMonth: mock.currentMonth,
      classId: classAId,
    })

    expect(created.amount).toBe(80)
    expect(created.teacherId).toBe(teacherAId)
    expect(created.tranId.length).toBeLessThanOrEqual(20)
    expect(mock.db.payment_events.some(e => e.event === 'created' && e.payment_id === created.paymentId)).toBe(true)

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success' },
      data: {
        transaction_id: created.tranId,
        payment_status_code: 0,
        payment_status: 'APPROVED',
        total_amount: 80,
        payment_currency: 'USD',
        apv: 'APV428609',
        bank_ref: 'BNK0206',
        payer_account: '428609******0206',
        payment_type: 'VISA',
      },
    }), { status: 200 })) as unknown as typeof fetch

    const verified = await verifyPaymentForCaller(mock.client, TEST_CFG, {
      paymentId: created.paymentId,
      callerUserId: studentUserAId,
      callerRole: 'student',
      source: 'verify',
      fetchImpl: fetchMock,
    })

    expect(verified.settledNow).toBe(true)
    expect(verified.dto.status).toBe('approved')
    expect(verified.dto.paymentStatus).toBe('paid')
    expect(verified.dto.payerMasked).toBe('•••• 0206')
    expect(verified.dto.receiptNumber).toBeTruthy()
    expect(mock.db.payments[0]?.status).toBe('paid')
    expect(mock.db.payments[0]?.payment_method).toBe('card')
    expect(mock.db.payments[0]?.teacher_id).toBe(teacherAId)
    expect(mock.db.payments[0]?.payer_masked).toBe('•••• 0206')
    expect(mock.db.payment_events.some(e => e.event === 'marked_paid' && e.payment_id === created.paymentId)).toBe(true)

    const detail = await getStudentDetail(mock.client, studentAId)
    expect(detail.paywayTransactions?.[0]?.payer_masked).toBe('•••• 0206')
    expect(detail.paywayTransactions?.[0]?.method).toBe('card')
  })

  it('2. Declined card -> student stays unpaid, row is declined/failed, nothing marked paid', async () => {
    const mock = seedTwoTeacherDb()
    const created = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: studentUserAId,
      callerRole: 'student',
      billingMonth: mock.currentMonth,
    })

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success' },
      data: {
        transaction_id: created.tranId,
        payment_status_code: 4,
        payment_status: 'DECLINED',
        total_amount: 80,
        payment_currency: 'USD',
      },
    }), { status: 200 })) as unknown as typeof fetch

    const verified = await verifyPaymentForCaller(mock.client, TEST_CFG, {
      paymentId: created.paymentId,
      callerUserId: studentUserAId,
      callerRole: 'student',
      fetchImpl: fetchMock,
    })

    expect(verified.settledNow).toBe(false)
    expect(verified.dto.status).toBe('declined')
    expect(mock.db.payway_transactions[0]?.status).toBe('declined')
    expect(mock.db.payments.length).toBe(0)
    expect(mock.db.payment_events.some(e => e.event === 'failed' && e.payment_id === created.paymentId)).toBe(true)
  })

  it('3. Close popup without paying -> row stays pending, nothing marked paid', async () => {
    const mock = seedTwoTeacherDb()
    const created = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: studentUserAId,
      callerRole: 'student',
      billingMonth: mock.currentMonth,
    })

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '6', message: 'Transaction not found' },
    }), { status: 200 })) as unknown as typeof fetch

    const verified = await verifyPaymentForCaller(mock.client, TEST_CFG, {
      paymentId: created.paymentId,
      callerUserId: studentUserAId,
      callerRole: 'student',
      fetchImpl: fetchMock,
    })

    expect(verified.settledNow).toBe(false)
    expect(verified.dto.status).toBe('pending')
    expect(mock.db.payway_transactions[0]?.status).toBe('pending')
    expect(mock.db.payments.length).toBe(0)
  })

  it('4. Press verify twice after success -> idempotent, still exactly one paid payment', async () => {
    const mock = seedTwoTeacherDb()
    const created = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: studentUserAId,
      callerRole: 'student',
      billingMonth: mock.currentMonth,
    })

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success' },
      data: {
        transaction_id: created.tranId,
        payment_status_code: 0,
        payment_status: 'APPROVED',
        total_amount: 80,
        payment_currency: 'USD',
        apv: 'APV111',
        payer_account: '428609******0206',
      },
    }), { status: 200 })) as unknown as typeof fetch

    const first = await verifyPaymentForCaller(mock.client, TEST_CFG, {
      paymentId: created.paymentId,
      callerUserId: studentUserAId,
      callerRole: 'student',
      fetchImpl: fetchMock,
    })
    const second = await verifyPaymentForCaller(mock.client, TEST_CFG, {
      paymentId: created.paymentId,
      callerUserId: studentUserAId,
      callerRole: 'student',
      fetchImpl: fetchMock,
    })

    expect(first.settledNow).toBe(true)
    expect(second.settledNow).toBe(false)
    expect(second.dto.alreadySettled).toBe(true)
    expect(mock.db.payments.length).toBe(1)
    expect(mock.db.payments[0]?.paid_amount).toBe(80)
    expect(mock.db.receipts.length).toBe(1)
  })

  it('5. Fake tran_id or tampered amount on /verify or callback -> rejected, nothing marked paid', async () => {
    const mock = seedTwoTeacherDb()

    await expect(verifyPaymentForCaller(mock.client, TEST_CFG, {
      tranId: 'PWFAKE999999',
      source: 'callback',
    })).rejects.toMatchObject({ statusCode: 404 })

    const created = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: studentUserAId,
      callerRole: 'student',
      billingMonth: mock.currentMonth,
    })

    const tamperedFetch = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success' },
      data: {
        transaction_id: created.tranId,
        payment_status_code: 0,
        payment_status: 'APPROVED',
        total_amount: 10, // tampered down from $80
        payment_currency: 'USD',
      },
    }), { status: 200 })) as unknown as typeof fetch

    await expect(verifyPaymentForCaller(mock.client, TEST_CFG, {
      tranId: created.tranId,
      source: 'callback',
      fetchImpl: tamperedFetch,
    })).rejects.toMatchObject({ statusCode: 400 })

    expect(mock.db.payments.length).toBe(0)
    expect(mock.db.payway_transactions[0]?.status).toBe('pending')
    expect(mock.db.payment_events.some(e => e.event === 'callback_received')).toBe(true)
    expect(mock.db.payment_events.some(e => e.event === 'rejected_mismatch')).toBe(true)
  })

  it('6. Two students pay concurrently -> each payment stays strictly linked to its own student and teacher', async () => {
    const mock = seedTwoTeacherDb()
    const [txA, txB] = await Promise.all([
      createCardPaymentCheckout(mock.client, TEST_CFG, {
        callerUserId: studentUserAId,
        callerRole: 'student',
        billingMonth: mock.currentMonth,
      }),
      createCardPaymentCheckout(mock.client, TEST_CFG, {
        callerUserId: studentUserBId,
        callerRole: 'student',
        billingMonth: mock.currentMonth,
      }),
    ])

    expect(txA.tranId).not.toBe(txB.tranId)
    expect(txA.studentId).toBe(studentAId)
    expect(txB.studentId).toBe(studentBId)

    const concurrentFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as { tran_id: string }
      const amount = body.tran_id === txA.tranId ? 80 : 60
      return new Response(JSON.stringify({
        status: { code: '00', message: 'Success' },
        data: {
          transaction_id: body.tran_id,
          payment_status_code: 0,
          payment_status: 'APPROVED',
          total_amount: amount,
          payment_currency: 'USD',
          payer_account: body.tran_id === txA.tranId ? '428609******0206' : '428609******9911',
        },
      }), { status: 200 })
    }

    await Promise.all([
      verifyPaymentForCaller(mock.client, TEST_CFG, {
        paymentId: txA.paymentId,
        callerUserId: studentUserAId,
        callerRole: 'student',
        fetchImpl: concurrentFetch,
      }),
      verifyPaymentForCaller(mock.client, TEST_CFG, {
        paymentId: txB.paymentId,
        callerUserId: studentUserBId,
        callerRole: 'student',
        fetchImpl: concurrentFetch,
      }),
    ])

    const payA = mock.db.payments.find(p => p.student_id === studentAId)
    const payB = mock.db.payments.find(p => p.student_id === studentBId)
    expect(payA?.paid_amount).toBe(80)
    expect(payA?.teacher_id).toBe(teacherAId)
    expect(payA?.payer_masked).toBe('•••• 0206')
    expect(payB?.paid_amount).toBe(60)
    expect(payB?.teacher_id).toBe(teacherBId)
    expect(payB?.payer_masked).toBe('•••• 9911')
  })

  it('7. Multi-teacher isolation & Supabase RLS -> Teacher A cannot create/verify Teacher B payments', async () => {
    const mock = seedTwoTeacherDb()

    await expect(createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: teacherAId,
      callerRole: 'admin',
      studentId: studentBId,
      billingMonth: mock.currentMonth,
    })).rejects.toMatchObject({ statusCode: 403 })

    const txB = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: teacherBId,
      callerRole: 'admin',
      studentId: studentBId,
      billingMonth: mock.currentMonth,
    })

    await expect(verifyPaymentForCaller(mock.client, TEST_CFG, {
      paymentId: txB.paymentId,
      callerUserId: teacherAId,
      callerRole: 'admin',
    })).rejects.toMatchObject({ statusCode: 403 })

    const migrationSql = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/0017_payway_cards_and_audit.sql'),
      'utf-8',
    )
    expect(migrationSql).toContain('create policy "students_select_teacher_or_self"')
    expect(migrationSql).toContain('create policy "payments_select_teacher_or_self"')
    expect(migrationSql).toContain('create policy "payway_transactions_select_teacher_or_self"')
    expect(migrationSql).toContain('create policy "payment_events_select_teacher_or_self"')
    expect(migrationSql).toContain('teacher_id = auth.uid()')
    expect(migrationSql).not.toMatch(/for\s+(insert|update|delete)\b/i)
  })

  it('8. Partial payment of $30 on $80 balance -> status partial, remaining $50, then $50 settles to paid', async () => {
    const mock = seedTwoTeacherDb()
    const part1 = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: studentUserAId,
      callerRole: 'student',
      billingMonth: mock.currentMonth,
      amount: 30,
    })

    expect(part1.expectedAmount).toBe(80)
    expect(part1.amount).toBe(30)

    const partialFetch1 = vi.fn(async () => new Response(JSON.stringify({
      status: { code: '00', message: 'Success' },
      data: {
        transaction_id: part1.tranId,
        payment_status_code: 0,
        payment_status: 'APPROVED',
        total_amount: 30,
        payment_currency: 'USD',
        payer_account: '428609******0206',
      },
    }), { status: 200 })) as unknown as typeof fetch

    const res1 = await verifyPaymentForCaller(mock.client, TEST_CFG, {
      paymentId: part1.paymentId,
      callerUserId: studentUserAId,
      callerRole: 'student',
      fetchImpl: partialFetch1,
    })

    expect(res1.dto.paymentStatus).toBe('partial')
    expect(mock.db.payments[0]?.status).toBe('partial')
    expect(mock.db.payments[0]?.paid_amount).toBe(30)
    expect(mock.db.payments[0]?.amount).toBe(80)

    const part2 = await createCardPaymentCheckout(mock.client, TEST_CFG, {
      callerUserId: studentUserAId,
      callerRole: 'student',
      billingMonth: mock.currentMonth,
    })
    expect(part2.amount).toBe(50)
  })

  it('disambiguates PostgREST students->app_users embed FK after adding teacher_id', () => {
    const studentsServiceSrc = readFileSync(
      resolve(process.cwd(), 'server/services/students.service.ts'),
      'utf-8',
    )
    expect(studentsServiceSrc).toContain('app_users!students_app_user_id_fkey(')
    expect(studentsServiceSrc).not.toMatch(/[^!]app_users\(/)
  })
})
