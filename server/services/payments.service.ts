import type { UpsertPaymentInput } from '#shared/schemas/payments'
import type {
  ClassSummaryDTO,
  PaymentItemDTO,
  PaymentMethod,
  PaymentsMonthDTO,
  PaymentStatus,
  ReceiptDTO,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatClassDisplayName } from '#shared/constants/content'
import { resolvePaymentState } from '#shared/schemas/payments'
import { calculateEffectiveTuition, computeDueDate, isPaymentOverdue, roundCurrency, sumClassesTuition } from '#shared/utils/tuition'
import { createError } from 'h3'
import { isMissingClassesSchemaError, listClassSummariesMap } from './classes.service'
import { createReceiptForPayment, listLatestReceiptsByPaymentIds } from './receipts.service'
import { getExchangeRateKhrSafe, getSchoolSettings } from './settings.service'
import { fetchStudentClassIdsMap } from './studentClasses.service'

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || err.code === '42P01'
    || err.code === 'PGRST205'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function isCheckConstraintError(err: { code?: string, message?: string } | null): boolean {
  return err?.code === '23514'
}

interface StudentBillingRow {
  id: string
  full_name: string
  contact: string | null
  active: boolean
  app_user_id: string | null
  class_id?: string | null
  student_code?: string | null
  custom_fee_override?: number | null
  discount_amount?: number | null
  is_free_tuition?: boolean | null
}

async function fetchStudentsForBilling(
  supabase: SupabaseClient,
  opts: { activeOnly?: boolean, ids?: string[] } = {},
): Promise<StudentBillingRow[]> {
  if (opts.ids && opts.ids.length === 0)
    return []

  const selects = [
    'id, full_name, contact, active, app_user_id, class_id, student_code, custom_fee_override, discount_amount, is_free_tuition',
    'id, full_name, contact, active, app_user_id, student_code, custom_fee_override, discount_amount, is_free_tuition',
    'id, full_name, contact, active, app_user_id, class_id',
    'id, full_name, contact, active, app_user_id',
  ]

  let lastError: { code?: string, message?: string } | null = null
  for (const cols of selects) {
    let query = supabase
      .from('students')
      .select(cols)
      .order('full_name', { ascending: true })

    if (opts.activeOnly)
      query = query.eq('active', true)
    if (opts.ids && opts.ids.length > 0)
      query = query.in('id', opts.ids)

    const res = await query
    if (!res.error)
      return (res.data ?? []) as unknown as StudentBillingRow[]

    lastError = res.error
    if (!isMissingColumnError(res.error) && !isMissingClassesSchemaError(res.error))
      throw createError({ statusCode: 500, message: res.error.message })
  }

  throw createError({ statusCode: 500, message: lastError?.message || 'Failed to load students' })
}

export async function getPaymentsByMonth(
  supabase: SupabaseClient,
  month: string,
): Promise<PaymentsMonthDTO> {
  const period = `${month}-01`
  const todayIso = new Date().toISOString().slice(0, 10)

  const [activeStudents, primaryPaymentsRes, classMap, exchangeRateKhr] = await Promise.all([
    fetchStudentsForBilling(supabase, { activeOnly: true }),
    supabase
      .from('payments')
      .select('id, student_id, base_amount, discount_amount, adjustment_amount, amount, paid_amount, currency, status, due_date, payment_method, reference_no, paid_at, note')
      .eq('period', period),
    listClassSummariesMap(supabase),
    getExchangeRateKhrSafe(supabase),
  ])

  let rawPayments: Array<Record<string, any>>
  if (isMissingColumnError(primaryPaymentsRes.error)) {
    const partialRes = await supabase
      .from('payments')
      .select('id, student_id, amount, paid_amount, currency, status, paid_at, note')
      .eq('period', period)

    if (!partialRes.error) {
      rawPayments = partialRes.data ?? []
    }
    else if (isMissingColumnError(partialRes.error)) {
      const fallbackRes = await supabase
        .from('payments')
        .select('id, student_id, amount, currency, status, paid_at, note')
        .eq('period', period)

      if (fallbackRes.error)
        throw createError({ statusCode: 500, message: fallbackRes.error.message })

      rawPayments = fallbackRes.data ?? []
    }
    else {
      throw createError({ statusCode: 500, message: partialRes.error.message })
    }
  }
  else {
    if (primaryPaymentsRes.error)
      throw createError({ statusCode: 500, message: primaryPaymentsRes.error.message })
    rawPayments = primaryPaymentsRes.data ?? []
  }

  // Include inactive students who already have a payment record in past historical months
  const currentMonth = todayIso.slice(0, 7)
  const activeIdSet = new Set(activeStudents.map(s => s.id))
  const missingStudentIds = month < currentMonth
    ? [...new Set(
        rawPayments
          .map(p => p.student_id as string)
          .filter(id => id && !activeIdSet.has(id)),
      )]
    : []
  const extraStudents = missingStudentIds.length > 0
    ? await fetchStudentsForBilling(supabase, { ids: missingStudentIds })
    : []
  const rawStudents = [...activeStudents, ...extraStudents]
    .sort((a, b) => a.full_name.localeCompare(b.full_name))

  const paymentIds = rawPayments.map(p => p.id).filter(Boolean) as string[]
  const [receiptsMap, studentClassMap] = await Promise.all([
    listLatestReceiptsByPaymentIds(supabase, paymentIds),
    fetchStudentClassIdsMap(supabase, rawStudents),
  ])
  const byStudent = new Map(rawPayments.map(p => [p.student_id, p]))

  let monthlyTotalExpected = 0
  let monthlyTotalPaid = 0
  let monthlyTotalRemaining = 0
  let paidCount = 0
  let partialCount = 0
  let unpaidCount = 0
  let overdueCount = 0
  let waivedCount = 0

  const items: PaymentItemDTO[] = rawStudents.map((student) => {
    const existing = byStudent.get(student.id)
    const classIds = studentClassMap.get(student.id) ?? (student.class_id ? [student.class_id] : [])
    const classes = classIds
      .map(cid => classMap.get(cid))
      .filter((c): c is ClassSummaryDTO => Boolean(c))
    const classId = classIds[0] ?? null
    const classInfo = classes[0] ?? null
    const summed = sumClassesTuition(classes, { exchangeRateKhr })
    const classPrice = summed.total

    const previewTuition = calculateEffectiveTuition({
      classPrice,
      customFeeOverride: student.custom_fee_override ?? null,
      discountAmount: student.discount_amount ?? 0,
      isFreeTuition: Boolean(student.is_free_tuition),
    })

    const existingRawAmount = existing ? Number(existing.amount) : Number.NaN
    const existingRawPaid
      = existing && existing.paid_amount !== undefined && existing.paid_amount !== null
        ? Number(existing.paid_amount)
        : (existing?.status === 'paid' && Number.isFinite(existingRawAmount) ? existingRawAmount : 0)

    const isStaleZeroRow = Boolean(
      existing
      && existing.status !== 'waived'
      && !student.is_free_tuition
      && (Number.isFinite(existingRawAmount) ? existingRawAmount === 0 : true)
      && (Number.isFinite(existingRawPaid) ? existingRawPaid === 0 : true)
      && previewTuition.netAmount > 0,
    )

    const effectiveExisting = isStaleZeroRow ? null : existing
    const rawAmount = effectiveExisting ? Number(effectiveExisting.amount) : previewTuition.netAmount
    const amount = Number.isFinite(rawAmount) ? rawAmount : previewTuition.netAmount
    const baseAmount = effectiveExisting && effectiveExisting.base_amount !== null && effectiveExisting.base_amount !== undefined
      ? (Number(effectiveExisting.base_amount) || amount)
      : (effectiveExisting ? amount : previewTuition.baseAmount)
    const discountAmount = effectiveExisting && effectiveExisting.discount_amount !== undefined && effectiveExisting.discount_amount !== null
      ? (Number(effectiveExisting.discount_amount) || 0)
      : (effectiveExisting ? 0 : previewTuition.discountAmount)
    const adjustmentAmount = effectiveExisting && effectiveExisting.adjustment_amount !== undefined && effectiveExisting.adjustment_amount !== null
      ? (Number(effectiveExisting.adjustment_amount) || 0)
      : 0

    const currency = existing?.currency || (classes.length > 0 ? summed.currency : 'USD')

    const rawPaid
      = effectiveExisting && effectiveExisting.paid_amount !== undefined && effectiveExisting.paid_amount !== null
        ? Number(effectiveExisting.paid_amount)
        : effectiveExisting?.status === 'paid'
          ? amount
          : 0
    const paidAmount = Number.isFinite(rawPaid) ? rawPaid : 0

    const initialStatus: PaymentStatus = effectiveExisting
      ? ((effectiveExisting.status || 'unpaid') as PaymentStatus)
      : (previewTuition.waived ? 'waived' : 'unpaid')

    const dueDate: string | null = existing?.due_date ?? null

    const derived = resolvePaymentState(
      amount,
      effectiveExisting ? paidAmount : undefined,
      initialStatus,
      dueDate ? { dueDate, today: todayIso } : undefined,
    )

    const overdue = isPaymentOverdue(derived.status, dueDate, todayIso)

    monthlyTotalExpected += derived.amount
    monthlyTotalPaid += derived.paidAmount
    monthlyTotalRemaining += derived.remaining

    if (derived.status === 'paid')
      paidCount++
    else if (derived.status === 'waived')
      waivedCount++
    else if (derived.status === 'overdue')
      overdueCount++
    else if (derived.status === 'partial')
      partialCount++
    else
      unpaidCount++

    const latestReceipt = existing?.id ? receiptsMap.get(existing.id) : undefined

    return {
      paymentId: existing?.id ?? null,
      studentId: student.id,
      studentCode: student.student_code ?? null,
      fullName: student.full_name,
      contact: student.contact ?? null,
      classId,
      classIds,
      classInfo,
      classes,
      hasLinkedUser: Boolean(student.app_user_id),
      baseAmount: roundCurrency(baseAmount),
      discountAmount: roundCurrency(discountAmount),
      adjustmentAmount: roundCurrency(adjustmentAmount),
      amount: derived.amount,
      paidAmount: derived.paidAmount,
      remaining: derived.remaining,
      currency,
      status: derived.status,
      dueDate,
      isOverdue: overdue,
      isFreeTuition: Boolean(student.is_free_tuition) || derived.status === 'waived',
      paymentMethod: (existing?.payment_method || 'cash') as PaymentMethod,
      referenceNo: existing?.reference_no ?? null,
      paidAt: existing?.paid_at ?? null,
      note: existing?.note ?? '',
      latestReceiptId: latestReceipt?.id ?? null,
      latestReceiptNumber: latestReceipt?.receipt_number ?? null,
    }
  })

  return {
    month,
    period,
    monthlyTotalExpected: roundCurrency(monthlyTotalExpected),
    monthlyTotalPaid: roundCurrency(monthlyTotalPaid),
    monthlyTotalRemaining: roundCurrency(monthlyTotalRemaining),
    paidCount,
    partialCount,
    unpaidCount,
    overdueCount,
    waivedCount,
    items,
  }
}

export async function generateMonthlyInvoices(
  supabase: SupabaseClient,
  month: string,
  opts: { recordedById?: string } = {},
): Promise<{ month: string, period: string, createdCount: number, skippedCount: number }> {
  const period = `${month}-01`
  const todayIso = new Date().toISOString().slice(0, 10)

  const [students, existingRes, classMap, settings] = await Promise.all([
    fetchStudentsForBilling(supabase, { activeOnly: true }),
    supabase.from('payments').select('student_id').eq('period', period),
    listClassSummariesMap(supabase),
    getSchoolSettings(supabase),
  ])

  if (existingRes.error) {
    throw createError({ statusCode: 500, message: existingRes.error.message })
  }

  const existingStudentIds = new Set((existingRes.data ?? []).map(r => r.student_id))
  const studentClassMap = await fetchStudentClassIdsMap(supabase, students)
  const dueDate = computeDueDate(month, settings.default_due_day)
  const isPastDue = todayIso > dueDate

  const rowsToInsert: Array<Record<string, unknown>> = []
  let skippedCount = 0

  for (const stu of students) {
    if (existingStudentIds.has(stu.id)) {
      skippedCount++
      continue
    }

    const classIds = studentClassMap.get(stu.id) ?? (stu.class_id ? [stu.class_id] : [])
    const classes = classIds
      .map(cid => classMap.get(cid))
      .filter((c): c is ClassSummaryDTO => Boolean(c))
    const summed = sumClassesTuition(classes, {
      fallbackCurrency: settings.default_currency,
      exchangeRateKhr: settings.exchange_rate_khr,
    })
    const totalClassPrice = summed.total
    const tuition = calculateEffectiveTuition({
      classPrice: totalClassPrice,
      customFeeOverride: stu.custom_fee_override ?? null,
      discountAmount: stu.discount_amount ?? 0,
      isFreeTuition: Boolean(stu.is_free_tuition),
    })

    const status: PaymentStatus = tuition.waived
      ? 'waived'
      : isPastDue && tuition.netAmount > 0
        ? 'overdue'
        : 'unpaid'

    rowsToInsert.push({
      student_id: stu.id,
      period,
      base_amount: tuition.baseAmount,
      discount_amount: tuition.discountAmount,
      adjustment_amount: 0,
      amount: tuition.netAmount,
      paid_amount: 0,
      currency: classes.length > 0 ? summed.currency : (settings.default_currency || 'USD'),
      status,
      due_date: dueDate,
      payment_method: 'cash',
      recorded_by: opts.recordedById ?? null,
      note: tuition.waived ? 'Free tuition waiver' : null,
    })
  }

  if (rowsToInsert.length === 0) {
    return { month, period, createdCount: 0, skippedCount }
  }

  const insertRes = await supabase
    .from('payments')
    .insert(rowsToInsert)
    .select('id')

  if (isMissingColumnError(insertRes.error) || isCheckConstraintError(insertRes.error)) {
    const legacyRows = rowsToInsert.map(r => ({
      student_id: r.student_id,
      period: r.period,
      amount: r.amount,
      paid_amount: 0,
      currency: r.currency,
      status: r.status === 'waived' ? 'paid' : 'unpaid',
      note: r.note,
    }))
    const fallbackRes = await supabase.from('payments').insert(legacyRows).select('id')
    if (fallbackRes.error) {
      throw createError({ statusCode: 500, message: fallbackRes.error.message })
    }
    return {
      month,
      period,
      createdCount: (fallbackRes.data ?? []).length,
      skippedCount,
    }
  }

  if (insertRes.error) {
    throw createError({ statusCode: 500, message: insertRes.error.message })
  }

  return {
    month,
    period,
    createdCount: (insertRes.data ?? []).length,
    skippedCount,
  }
}

export async function upsertPayment(
  supabase: SupabaseClient,
  input: UpsertPaymentInput,
  opts: {
    recordedById?: string
    issuedByName?: string
    teacherId?: string | null
    classId?: string | null
    payerMasked?: string | null
  } = {},
) {
  const period = `${input.month}-01`
  const todayIso = new Date().toISOString().slice(0, 10)

  // Look up existing payment + student info so we preserve base_amount and issue accurate receipts
  const [existingRes, studentRes, classMap] = await Promise.all([
    supabase
      .from('payments')
      .select('*')
      .eq('student_id', input.studentId)
      .eq('period', period)
      .maybeSingle(),
    supabase
      .from('students')
      .select('id, full_name, student_code, class_id')
      .eq('id', input.studentId)
      .maybeSingle(),
    listClassSummariesMap(supabase),
  ])

  let studentRow: { id: string, full_name: string, student_code?: string | null, class_id?: string | null } | null = null
  if (!studentRes.error) {
    studentRow = studentRes.data ?? null
  }
  else if (isMissingColumnError(studentRes.error)) {
    const selects = [
      'id, full_name, student_code',
      'id, full_name, class_id',
      'id, full_name',
    ]
    for (const cols of selects) {
      const fallbackStu = await supabase
        .from('students')
        .select(cols)
        .eq('id', input.studentId)
        .maybeSingle()

      if (!fallbackStu.error) {
        studentRow = (fallbackStu.data as typeof studentRow) ?? null
        break
      }
      if (!isMissingColumnError(fallbackStu.error))
        break
    }
  }

  const existing = existingRes.error ? null : (existingRes.data as Record<string, any> | null)
  const prevPaidAmount = existing && existing.paid_amount !== undefined && existing.paid_amount !== null
    ? Number(existing.paid_amount) || 0
    : existing?.status === 'paid'
      ? Number(existing.amount) || 0
      : 0

  const effectiveDueDate = input.dueDate !== undefined ? input.dueDate : (existing?.due_date ?? null)
  const resolved = resolvePaymentState(
    input.amount,
    input.paidAmount,
    input.status,
    effectiveDueDate ? { dueDate: effectiveDueDate, today: todayIso } : undefined,
  )

  const baseAmount = input.baseAmount !== undefined
    ? roundCurrency(input.baseAmount)
    : existing?.base_amount !== null && existing?.base_amount !== undefined
      ? roundCurrency(Number(existing.base_amount))
      : resolved.amount

  const discountAmount = input.discountAmount !== undefined
    ? roundCurrency(input.discountAmount)
    : roundCurrency(Number(existing?.discount_amount) || 0)

  const adjustmentAmount = input.adjustmentAmount !== undefined
    ? roundCurrency(input.adjustmentAmount)
    : roundCurrency(Number(existing?.adjustment_amount) || 0)

  const paymentMethod: PaymentMethod = input.paymentMethod || (existing?.payment_method as PaymentMethod) || 'cash'
  const hasExplicitPaymentDate = Boolean(input.paymentDate && !Number.isNaN(new Date(input.paymentDate).getTime()))
  let paidAt: string | null = null
  if (resolved.paidAmount > 0 || resolved.status === 'paid') {
    if (hasExplicitPaymentDate) {
      paidAt = new Date(input.paymentDate!).toISOString()
    }
    else if (existing?.paid_at && resolved.paidAmount <= prevPaidAmount) {
      paidAt = existing.paid_at
    }
    else {
      paidAt = new Date().toISOString()
    }
  }

  const baseUpsertPayload = {
    student_id: input.studentId,
    period,
    base_amount: baseAmount,
    discount_amount: discountAmount,
    adjustment_amount: adjustmentAmount,
    amount: resolved.amount,
    paid_amount: resolved.paidAmount,
    currency: input.currency,
    status: resolved.status,
    due_date: effectiveDueDate,
    payment_method: paymentMethod,
    reference_no: input.referenceNo !== undefined ? (input.referenceNo || null) : (existing?.reference_no ?? null),
    recorded_by: opts.recordedById ?? existing?.recorded_by ?? null,
    paid_at: paidAt,
    note: input.note !== undefined ? (input.note || null) : (existing?.note ?? null),
    updated_at: new Date().toISOString(),
  }

  const extendedUpsertPayload: Record<string, unknown> = {
    ...baseUpsertPayload,
    ...(opts.teacherId !== undefined ? { teacher_id: opts.teacherId } : {}),
    ...(opts.classId !== undefined ? { class_id: opts.classId } : {}),
    ...(opts.payerMasked !== undefined ? { payer_masked: opts.payerMasked } : {}),
  }

  let primaryRes = await supabase
    .from('payments')
    .upsert(extendedUpsertPayload, { onConflict: 'student_id,period' })
    .select('id, student_id, period, base_amount, discount_amount, adjustment_amount, amount, paid_amount, currency, status, due_date, payment_method, reference_no, paid_at, note')
    .single()

  // Retry without 0017 optional columns if migration 0017 has not been applied yet
  if (primaryRes.error && isMissingColumnError(primaryRes.error) && (opts.teacherId !== undefined || opts.classId !== undefined || opts.payerMasked !== undefined)) {
    primaryRes = await supabase
      .from('payments')
      .upsert(baseUpsertPayload, { onConflict: 'student_id,period' })
      .select('id, student_id, period, base_amount, discount_amount, adjustment_amount, amount, paid_amount, currency, status, due_date, payment_method, reference_no, paid_at, note')
      .single()
  }

  // Fallback to 'khqr' if payments_payment_method_check hasn't been expanded to include 'card' yet
  if (primaryRes.error && isCheckConstraintError(primaryRes.error) && paymentMethod === 'card') {
    primaryRes = await supabase
      .from('payments')
      .upsert({
        ...baseUpsertPayload,
        payment_method: 'khqr',
      }, { onConflict: 'student_id,period' })
      .select('id, student_id, period, base_amount, discount_amount, adjustment_amount, amount, paid_amount, currency, status, due_date, payment_method, reference_no, paid_at, note')
      .single()
  }

  let savedRow: Record<string, any>
  if (isMissingColumnError(primaryRes.error) || isCheckConstraintError(primaryRes.error)) {
    const legacyStatus: 'paid' | 'partial' | 'unpaid'
      = resolved.status === 'paid' || resolved.status === 'waived'
        ? 'paid'
        : resolved.status === 'partial' || (resolved.status === 'overdue' && resolved.paidAmount > 0)
          ? 'partial'
          : 'unpaid'

    const partialRes = await supabase
      .from('payments')
      .upsert(
        {
          student_id: input.studentId,
          period,
          amount: resolved.amount,
          paid_amount: resolved.paidAmount,
          currency: input.currency,
          status: legacyStatus,
          paid_at: paidAt,
          note: input.note || null,
        },
        { onConflict: 'student_id,period' },
      )
      .select('id, student_id, period, amount, paid_amount, currency, status, paid_at, note')
      .single()

    if (!partialRes.error && partialRes.data) {
      savedRow = partialRes.data
    }
    else if (isMissingColumnError(partialRes.error) || isCheckConstraintError(partialRes.error)) {
      if (legacyStatus === 'partial') {
        throw createError({
          statusCode: 400,
          message: 'Partial payments require running supabase/migrations/0003_partial_payments.sql in Supabase SQL Editor first.',
        })
      }

      const fallbackRes = await supabase
        .from('payments')
        .upsert(
          {
            student_id: input.studentId,
            period,
            amount: resolved.amount,
            currency: input.currency,
            status: legacyStatus,
            paid_at: paidAt,
            note: input.note || null,
          },
          { onConflict: 'student_id,period' },
        )
        .select('id, student_id, period, amount, currency, status, paid_at, note')
        .single()

      if (fallbackRes.error) {
        throw createError({ statusCode: 500, message: fallbackRes.error.message })
      }
      savedRow = fallbackRes.data
    }
    else {
      throw createError({ statusCode: 500, message: partialRes.error?.message || 'Failed to save payment' })
    }
  }
  else {
    if (primaryRes.error) {
      throw createError({ statusCode: 500, message: primaryRes.error.message })
    }
    savedRow = primaryRes.data
  }

  let receipt: ReceiptDTO | null = null
  const shouldIssueReceipt = resolved.paidAmount > 0 && (!existing || resolved.paidAmount !== prevPaidAmount)
  if (shouldIssueReceipt && savedRow?.id) {
    const incrementalPaid = resolved.paidAmount > prevPaidAmount
      ? roundCurrency(resolved.paidAmount - prevPaidAmount)
      : resolved.paidAmount
    const stuClassMap = await fetchStudentClassIdsMap(
      supabase,
      studentRow ? [{ id: studentRow.id, class_id: studentRow.class_id ?? null }] : [],
    )
    const stuClassIds = studentRow ? (stuClassMap.get(studentRow.id) ?? (studentRow.class_id ? [studentRow.class_id] : [])) : []
    const classes = stuClassIds
      .map(cid => classMap.get(cid))
      .filter((c): c is ClassSummaryDTO => Boolean(c))
    const className = classes.length > 0
      ? classes.map(formatClassDisplayName).join(', ')
      : null

    receipt = await createReceiptForPayment(supabase, {
      paymentId: savedRow.id,
      studentId: input.studentId,
      studentName: studentRow?.full_name || 'Student',
      studentCode: studentRow?.student_code ?? null,
      className,
      period,
      amountPaid: incrementalPaid,
      remainingBalance: resolved.remaining,
      currency: input.currency,
      paymentMethod,
      paymentDate: paidAt || new Date().toISOString(),
      issuedByName: opts.issuedByName || 'Admin',
      note: input.note ?? null,
    })
  }

  return {
    ...savedRow,
    receipt,
  }
}

export async function deletePayment(
  supabase: SupabaseClient,
  paymentId: string,
  opts: { force?: boolean } = {},
) {
  if (!opts.force) {
    try {
      const { data: paywayRows, error: pwErr } = await supabase
        .from('payway_transactions')
        .select('id, tran_id, status')
        .eq('payment_id', paymentId)
        .eq('status', 'approved')
        .limit(1)

      if (!pwErr && Array.isArray(paywayRows) && paywayRows.length > 0) {
        throw createError({
          statusCode: 409,
          message: 'This payment was verified via ABA PayWay. Confirm force deletion to clear it.',
        })
      }
    }
    catch (err: any) {
      if (err?.statusCode === 409)
        throw err
    }
  }

  const { error } = await supabase
    .from('payments')
    .delete()
    .eq('id', paymentId)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
}
