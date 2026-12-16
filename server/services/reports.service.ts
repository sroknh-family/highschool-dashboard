import type { ReportQueryInput } from '#shared/schemas/reports'
import type {
  FinancialReportDTO,
  FinancialReportPaymentDTO,
  PaymentMethod,
  PaymentStatus,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatClassDisplayName } from '#shared/constants/content'
import { resolvePaymentState } from '#shared/schemas/payments'
import { convertCurrencyAmount, roundCurrency } from '#shared/utils/tuition'
import { createError } from 'h3'
import { listClassSummariesMap } from './classes.service'
import { listLatestReceiptsByPaymentIds } from './receipts.service'
import { getExchangeRateKhrSafe } from './settings.service'
import { fetchStudentClassIdsMap } from './studentClasses.service'

function isMissingSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || err.code === '42P01'
    || err.code === 'PGRST205'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function formatMonthShort(month: string): string {
  const [y, m] = month.split('-')
  const d = new Date(Date.UTC(Number(y), Number(m) - 1, 1))
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' })
}

async function fetchStudentsForReport(
  supabase: SupabaseClient,
  primaryRes: { data: Array<Record<string, any>> | null, error: { code?: string, message?: string } | null },
): Promise<Array<Record<string, any>>> {
  if (!primaryRes.error)
    return primaryRes.data ?? []

  if (!isMissingSchemaError(primaryRes.error))
    throw createError({ statusCode: 500, message: primaryRes.error.message })

  // Ordered fallback ladder: 0006 without 0005 -> 0005 without 0006 -> base 0001
  const selects = [
    'id, full_name, student_code',
    'id, full_name, class_id',
    'id, full_name',
  ]

  let lastError = primaryRes.error
  for (const cols of selects) {
    const res = await supabase.from('students').select(cols)
    if (!res.error)
      return (res.data ?? []) as Array<Record<string, any>>
    lastError = res.error
    if (!isMissingSchemaError(res.error))
      throw createError({ statusCode: 500, message: res.error.message })
  }

  throw createError({ statusCode: 500, message: lastError.message })
}

export async function getFinancialReport(
  supabase: SupabaseClient,
  filters: ReportQueryInput = {},
): Promise<FinancialReportDTO> {
  const todayIso = new Date().toISOString().slice(0, 10)
  const currentMonth = todayIso.slice(0, 7)
  const currentYear = todayIso.slice(0, 4)
  const rawFrom = filters.from || `${currentYear}-01-01`
  const rawTo = filters.to || `${currentMonth}-${String(new Date(Date.UTC(Number(currentYear), Number(currentMonth.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`
  const [from, to] = rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom]

  const [studentsRes, classMap, exchangeRateKhr, paymentsRes, receiptsRes] = await Promise.all([
    supabase.from('students').select('id, full_name, student_code, class_id'),
    listClassSummariesMap(supabase),
    getExchangeRateKhrSafe(supabase),
    supabase
      .from('payments')
      .select('id, student_id, period, amount, paid_amount, currency, status, due_date, payment_method, reference_no, paid_at, note')
      .order('period', { ascending: false }),
    supabase
      .from('receipts')
      .select('id, payment_id, student_id, amount_paid, payment_date, period'),
  ])

  const studentRows = await fetchStudentsForReport(supabase, studentsRes)

  let rawPayments: Array<Record<string, any>> = []
  if (paymentsRes.error && isMissingSchemaError(paymentsRes.error)) {
    const fbPay = await supabase
      .from('payments')
      .select('id, student_id, period, amount, paid_amount, currency, status, paid_at, note')
      .order('period', { ascending: false })
    if (!fbPay.error) {
      rawPayments = fbPay.data ?? []
    }
    else if (isMissingSchemaError(fbPay.error)) {
      const legacyPay = await supabase
        .from('payments')
        .select('id, student_id, period, amount, currency, status, paid_at, note')
        .order('period', { ascending: false })
      if (legacyPay.error)
        throw createError({ statusCode: 500, message: legacyPay.error.message })
      rawPayments = legacyPay.data ?? []
    }
    else {
      throw createError({ statusCode: 500, message: fbPay.error.message })
    }
  }
  else {
    if (paymentsRes.error)
      throw createError({ statusCode: 500, message: paymentsRes.error.message })
    rawPayments = paymentsRes.data ?? []
  }

  const receiptRows: Array<Record<string, any>> = (!receiptsRes.error && receiptsRes.data) ? receiptsRes.data : []

  const studentClassMap = await fetchStudentClassIdsMap(
    supabase,
    studentRows as Array<{ id: string, class_id?: string | null }>,
  )

  const studentMap = new Map(studentRows.map(s => [s.id, {
    full_name: s.full_name,
    student_code: s.student_code ?? null,
    class_id: s.class_id ?? null,
    classIds: studentClassMap.get(s.id) ?? (s.class_id ? [s.class_id] : []),
  }]))

  const paymentIds = rawPayments.map(p => p.id).filter(Boolean) as string[]
  const latestReceiptsMap = await listLatestReceiptsByPaymentIds(supabase, paymentIds)

  // Cash-basis KPIs using receipts where available, capped at each payment's live paid_amount
  // so downward edits or resets don't double-count superseded receipts.
  const actualPaidByPaymentId = new Map<string, number>()
  for (const p of rawPayments) {
    if (!p.id)
      continue
    const rawAmount = Number(p.amount) || 0
    const rawPaid = p.paid_amount !== undefined && p.paid_amount !== null
      ? Number(p.paid_amount) || 0
      : p.status === 'paid'
        ? rawAmount
        : 0
    actualPaidByPaymentId.set(p.id, Math.max(0, roundCurrency(rawPaid)))
  }

  const receiptsByPayment = new Map<string, Array<Record<string, any>>>()
  for (const r of receiptRows) {
    if (!r.payment_id)
      continue
    const list = receiptsByPayment.get(r.payment_id) ?? []
    list.push(r)
    receiptsByPayment.set(r.payment_id, list)
  }

  const paymentIdsWithReceipts = new Set(receiptsByPayment.keys())
  let dailyRevenue = 0
  let monthlyRevenue = 0
  let yearlyRevenue = 0

  const addRevenueForDate = (dateStr: string, amt: number) => {
    if (!dateStr || amt <= 0)
      return
    if (dateStr === todayIso)
      dailyRevenue += amt
    if (dateStr.startsWith(currentMonth))
      monthlyRevenue += amt
    if (dateStr.startsWith(currentYear))
      yearlyRevenue += amt
  }

  for (const [pid, recs] of receiptsByPayment.entries()) {
    const sample = recs[0]!
    const stu = studentMap.get(sample.student_id)
    if (filters.studentId && sample.student_id !== filters.studentId)
      continue
    if (filters.classId && !(stu?.classIds ?? []).includes(filters.classId))
      continue

    const livePaid = actualPaidByPaymentId.get(pid)
    if (livePaid !== undefined && livePaid <= 0)
      continue

    const receiptTotal = roundCurrency(recs.reduce((sum, r) => sum + (Number(r.amount_paid) || 0), 0))
    if (livePaid !== undefined && receiptTotal > livePaid) {
      const latest = [...recs].sort((a, b) =>
        String(b.payment_date || '').localeCompare(String(a.payment_date || '')),
      )[0]!
      addRevenueForDate(String(latest.payment_date || '').slice(0, 10), livePaid)
      continue
    }

    for (const r of recs) {
      addRevenueForDate(String(r.payment_date || '').slice(0, 10), Number(r.amount_paid) || 0)
    }
  }

  for (const p of rawPayments) {
    if (paymentIdsWithReceipts.has(p.id))
      continue
    const stu = studentMap.get(p.student_id)
    if (filters.studentId && p.student_id !== filters.studentId)
      continue
    if (filters.classId && !(stu?.classIds ?? []).includes(filters.classId))
      continue
    const paidAt = p.paid_at ? String(p.paid_at).slice(0, 10) : ''
    if (!paidAt)
      continue
    const amt = p.paid_amount !== undefined && p.paid_amount !== null
      ? Number(p.paid_amount) || 0
      : p.status === 'paid'
        ? Number(p.amount) || 0
        : 0
    addRevenueForDate(paidAt, amt)
  }

  let filteredRevenue = 0
  let totalUnpaidTuition = 0
  let totalOutstandingBalance = 0
  let unpaidInvoiceCount = 0

  const monthAgg = new Map<string, { collected: number, expected: number }>()
  const classAgg = new Map<string, { classId: string | null, className: string, collected: number, outstanding: number, count: number }>()
  const filteredPayments: FinancialReportPaymentDTO[] = []

  for (const p of rawPayments) {
    const stu = studentMap.get(p.student_id)
    const stuClassIds = stu?.classIds ?? []
    const classId = stuClassIds[0] ?? null
    if (filters.studentId && p.student_id !== filters.studentId)
      continue
    if (filters.classId && !stuClassIds.includes(filters.classId))
      continue

    const periodDate = String(p.period || '').slice(0, 10)
    const paidDate = p.paid_at ? String(p.paid_at).slice(0, 10) : ''
    const referenceDate = paidDate || periodDate
    const inRange = ((!from || referenceDate >= from) && (!to || referenceDate <= to))
      || ((!from || periodDate >= from) && (!to || periodDate <= to))

    if (!inRange)
      continue

    const rawAmount = Number(p.amount) || 0
    const rawPaid = p.paid_amount !== undefined && p.paid_amount !== null
      ? Number(p.paid_amount) || 0
      : p.status === 'paid'
        ? rawAmount
        : 0

    const resolved = resolvePaymentState(
      rawAmount,
      rawPaid,
      (p.status || 'unpaid') as PaymentStatus,
      p.due_date ? { dueDate: p.due_date, today: todayIso } : undefined,
    )

    const stuClasses = stuClassIds
      .map(cid => classMap.get(cid))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
    const cls = filters.classId ? (classMap.get(filters.classId) ?? stuClasses[0] ?? null) : (stuClasses[0] ?? null)
    const className = stuClasses.length > 0
      ? stuClasses.map(formatClassDisplayName).join(', ')
      : 'Unassigned'

    filteredRevenue += resolved.paidAmount
    if (resolved.remaining > 0) {
      totalOutstandingBalance += resolved.remaining
      unpaidInvoiceCount++
      if (resolved.paidAmount === 0) {
        totalUnpaidTuition += resolved.remaining
      }
    }

    const monthKey = periodDate.slice(0, 7)
    if (monthKey) {
      const mBucket = monthAgg.get(monthKey) ?? { collected: 0, expected: 0 }
      mBucket.collected += resolved.paidAmount
      mBucket.expected += resolved.amount
      monthAgg.set(monthKey, mBucket)
    }

    if (stuClasses.length === 0) {
      const cBucket = classAgg.get('__unassigned__') ?? {
        classId: null,
        className: 'Unassigned',
        collected: 0,
        outstanding: 0,
        count: 0,
      }
      cBucket.collected += resolved.paidAmount
      cBucket.outstanding += resolved.remaining
      cBucket.count++
      classAgg.set('__unassigned__', cBucket)
    }
    else {
      const normalizedPrices = stuClasses.map(c =>
        Math.max(0, convertCurrencyAmount(Math.max(0, c.price), c.currency, 'USD', exchangeRateKhr)),
      )
      const totalClassPrice = normalizedPrices.reduce((sum, p) => sum + p, 0)
      for (let i = 0; i < stuClasses.length; i++) {
        const info = stuClasses[i]!
        if (filters.classId && info.id !== filters.classId)
          continue
        const weight = totalClassPrice > 0 ? normalizedPrices[i]! / totalClassPrice : (1 / stuClasses.length)
        const cBucket = classAgg.get(info.id) ?? {
          classId: info.id,
          className: formatClassDisplayName(info),
          collected: 0,
          outstanding: 0,
          count: 0,
        }
        cBucket.collected += resolved.paidAmount * weight
        cBucket.outstanding += resolved.remaining * weight
        cBucket.count++
        classAgg.set(info.id, cBucket)
      }
    }

    const receipt = latestReceiptsMap.get(p.id)
    filteredPayments.push({
      paymentId: p.id,
      studentId: p.student_id,
      studentCode: stu?.student_code ?? null,
      studentName: stu?.full_name || 'Student',
      classId,
      className: cls ? className : null,
      period: monthKey,
      amount: resolved.amount,
      paidAmount: resolved.paidAmount,
      remaining: resolved.remaining,
      currency: p.currency || 'USD',
      status: resolved.status,
      paymentMethod: (p.payment_method || 'cash') as PaymentMethod,
      referenceNo: p.reference_no ?? null,
      paidAt: p.paid_at ?? null,
      dueDate: p.due_date ?? null,
      note: p.note ?? null,
      receiptId: receipt?.id ?? null,
      receiptNumber: receipt?.receipt_number ?? null,
    })
  }

  const revenueByMonth = [...monthAgg.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, v]) => ({
      month,
      label: formatMonthShort(month),
      collected: roundCurrency(v.collected),
      expected: roundCurrency(v.expected),
    }))

  const revenueByClass = [...classAgg.values()]
    .map(c => ({
      ...c,
      collected: roundCurrency(c.collected),
      outstanding: roundCurrency(c.outstanding),
    }))
    .sort((a, b) => b.collected - a.collected)

  return {
    from,
    to,
    dailyRevenue: roundCurrency(dailyRevenue),
    monthlyRevenue: roundCurrency(monthlyRevenue),
    yearlyRevenue: roundCurrency(yearlyRevenue),
    filteredRevenue: roundCurrency(filteredRevenue),
    totalUnpaidTuition: roundCurrency(totalUnpaidTuition),
    totalOutstandingBalance: roundCurrency(totalOutstandingBalance),
    unpaidInvoiceCount,
    revenueByMonth,
    revenueByClass,
    payments: filteredPayments,
  }
}
