import type { UpsertPaymentInput } from '#shared/schemas/payments'
import type { PaymentsMonthDTO, PaymentStatus } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolvePaymentState } from '#shared/schemas/payments'
import { createError } from 'h3'
import { isMissingClassesSchemaError, listClassSummariesMap } from './classes.service'

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

function isCheckConstraintError(err: { code?: string, message?: string } | null): boolean {
  return err?.code === '23514'
}

export async function getPaymentsByMonth(
  supabase: SupabaseClient,
  month: string,
): Promise<PaymentsMonthDTO> {
  const period = `${month}-01`

  const [primaryStudentsRes, primaryPaymentsRes, classMap] = await Promise.all([
    supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, class_id')
      .eq('active', true)
      .order('full_name', { ascending: true }),
    supabase
      .from('payments')
      .select('id, student_id, amount, paid_amount, currency, status, paid_at, note')
      .eq('period', period),
    listClassSummariesMap(supabase),
  ])

  let rawStudents: Array<{
    id: string
    full_name: string
    contact: string | null
    active: boolean
    app_user_id: string | null
    class_id?: string | null
  }>

  if (isMissingClassesSchemaError(primaryStudentsRes.error)) {
    const fallbackStudentsRes = await supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id')
      .eq('active', true)
      .order('full_name', { ascending: true })

    if (fallbackStudentsRes.error)
      throw createError({ statusCode: 500, message: fallbackStudentsRes.error.message })

    rawStudents = fallbackStudentsRes.data ?? []
  }
  else {
    if (primaryStudentsRes.error)
      throw createError({ statusCode: 500, message: primaryStudentsRes.error.message })

    rawStudents = primaryStudentsRes.data ?? []
  }

  let rawPayments: Array<{
    id: string
    student_id: string
    amount: number
    paid_amount?: number | null
    currency: string
    status: string
    paid_at: string | null
    note: string | null
  }>

  if (isMissingColumnError(primaryPaymentsRes.error)) {
    const fallbackRes = await supabase
      .from('payments')
      .select('id, student_id, amount, currency, status, paid_at, note')
      .eq('period', period)

    if (fallbackRes.error)
      throw createError({ statusCode: 500, message: fallbackRes.error.message })

    rawPayments = fallbackRes.data ?? []
  }
  else {
    if (primaryPaymentsRes.error)
      throw createError({ statusCode: 500, message: primaryPaymentsRes.error.message })
    rawPayments = primaryPaymentsRes.data ?? []
  }

  const byStudent = new Map(rawPayments.map(p => [p.student_id, p]))

  let monthlyTotalExpected = 0
  let monthlyTotalPaid = 0
  let monthlyTotalRemaining = 0
  let paidCount = 0
  let partialCount = 0
  let unpaidCount = 0

  const items = rawStudents.map((student) => {
    const existing = byStudent.get(student.id)
    const classId = student.class_id ?? null
    const classInfo = classId ? (classMap.get(classId) ?? null) : null
    const defaultAmount = classInfo ? classInfo.price : 0
    const rawAmount = existing ? Number(existing.amount) : defaultAmount
    const amount = Number.isFinite(rawAmount) ? rawAmount : defaultAmount
    const currency = existing?.currency || classInfo?.currency || 'USD'

    const rawPaid
      = existing && existing.paid_amount !== undefined && existing.paid_amount !== null
        ? Number(existing.paid_amount)
        : existing?.status === 'paid'
          ? amount
          : 0
    const paidAmount = Number.isFinite(rawPaid) ? rawPaid : 0

    const derived = resolvePaymentState(
      amount,
      existing ? paidAmount : undefined,
      (existing?.status || 'unpaid') as PaymentStatus,
    )

    monthlyTotalExpected += derived.amount
    monthlyTotalPaid += derived.paidAmount
    monthlyTotalRemaining += derived.remaining

    if (derived.status === 'paid')
      paidCount++
    else if (derived.status === 'partial')
      partialCount++
    else
      unpaidCount++

    return {
      paymentId: existing?.id ?? null,
      studentId: student.id,
      fullName: student.full_name,
      contact: student.contact ?? null,
      classId,
      classInfo,
      hasLinkedUser: Boolean(student.app_user_id),
      amount: derived.amount,
      paidAmount: derived.paidAmount,
      remaining: derived.remaining,
      currency,
      status: derived.status,
      paidAt: existing?.paid_at ?? null,
      note: existing?.note ?? '',
    }
  })

  return {
    month,
    period,
    monthlyTotalExpected: Number(monthlyTotalExpected.toFixed(2)),
    monthlyTotalPaid: Number(monthlyTotalPaid.toFixed(2)),
    monthlyTotalRemaining: Number(monthlyTotalRemaining.toFixed(2)),
    paidCount,
    partialCount,
    unpaidCount,
    items,
  }
}

export async function upsertPayment(supabase: SupabaseClient, input: UpsertPaymentInput) {
  const period = `${input.month}-01`
  const resolved = resolvePaymentState(input.amount, input.paidAmount, input.status)
  const paidAt = resolved.status === 'unpaid' ? null : new Date().toISOString()

  const primaryRes = await supabase
    .from('payments')
    .upsert(
      {
        student_id: input.studentId,
        period,
        amount: resolved.amount,
        paid_amount: resolved.paidAmount,
        currency: input.currency,
        status: resolved.status,
        paid_at: paidAt,
        note: input.note || null,
      },
      { onConflict: 'student_id,period' },
    )
    .select('id, student_id, period, amount, paid_amount, currency, status, paid_at, note')
    .single()

  if (isMissingColumnError(primaryRes.error) || isCheckConstraintError(primaryRes.error)) {
    if (resolved.status === 'partial') {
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
          status: resolved.status,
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
    return fallbackRes.data
  }

  if (primaryRes.error) {
    throw createError({ statusCode: 500, message: primaryRes.error.message })
  }

  return primaryRes.data
}

export async function deletePayment(supabase: SupabaseClient, paymentId: string) {
  const { error } = await supabase
    .from('payments')
    .delete()
    .eq('id', paymentId)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
}
