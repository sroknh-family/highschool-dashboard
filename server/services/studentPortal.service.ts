import type { PaymentStatus, StudentPortalMeDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolvePaymentState } from '#shared/schemas/payments'
import { calculateEffectiveTuition, sumClassesTuition } from '#shared/utils/tuition'
import { createError } from 'h3'
import { ensureStudentRecordForUser } from './approvals.service'
import { getSchoolSettings } from './settings.service'
import { getStudentDetail } from './students.service'

export async function getStudentPortalMe(
  supabase: SupabaseClient,
  appUserId: string,
  opts: { paywayEnabled?: boolean, paywaySandbox?: boolean } = {},
): Promise<StudentPortalMeDTO> {
  const currentMonth = new Date().toISOString().slice(0, 7)
  const currentPeriod = `${currentMonth}-01`
  const todayIso = new Date().toISOString().slice(0, 10)

  const [studentLookup, settings] = await Promise.all([
    supabase
      .from('students')
      .select('id')
      .eq('app_user_id', appUserId)
      .order('active', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
    getSchoolSettings(supabase),
  ])

  if (studentLookup.error) {
    throw createError({ statusCode: 500, message: studentLookup.error.message })
  }

  let resolvedStudentId = studentLookup.data?.id ?? null

  if (!resolvedStudentId) {
    try {
      const { data: appUser } = await supabase
        .from('app_users')
        .select('id, role, status')
        .eq('id', appUserId)
        .maybeSingle()

      if (appUser?.role === 'student' && appUser?.status === 'approved') {
        const created = await ensureStudentRecordForUser(supabase, appUserId)
        resolvedStudentId = created?.id ? String(created.id) : null
      }
    }
    catch {
      // Best-effort self-healing; fall back cleanly to null student if creation fails
    }
  }

  if (!resolvedStudentId) {
    return {
      student: null,
      currentMonth,
      academicYear: settings.academic_year,
      currentPayment: null,
      receipts: [],
      otherInvoices: [],
      paymentQrUrl: settings.payment_qr_url,
      schoolName: settings.school_name,
      paywayEnabled: Boolean(opts.paywayEnabled),
      paywaySandbox: Boolean(opts.paywaySandbox),
    }
  }

  const detail = await getStudentDetail(supabase, resolvedStudentId)
  const existingCurrent = detail.payments.find(p => p.period.slice(0, 7) === currentMonth)
  const summed = sumClassesTuition(detail.student.classes, {
    fallbackCurrency: settings.default_currency,
    exchangeRateKhr: settings.exchange_rate_khr,
  })
  const totalClassPrice = summed.total
  const tuition = calculateEffectiveTuition({
    classPrice: totalClassPrice,
    customFeeOverride: detail.student.custom_fee_override,
    discountAmount: detail.student.discount_amount,
    isFreeTuition: detail.student.is_free_tuition,
  })
  const isStaleZeroRow = Boolean(
    existingCurrent
    && existingCurrent.status !== 'waived'
    && !detail.student.is_free_tuition
    && existingCurrent.amount === 0
    && existingCurrent.paid_amount === 0
    && tuition.netAmount > 0,
  )

  let currentPayment: StudentPortalMeDTO['currentPayment']
  if (existingCurrent && !isStaleZeroRow) {
    const resolved = resolvePaymentState(
      existingCurrent.amount,
      existingCurrent.paid_amount,
      existingCurrent.status,
      existingCurrent.due_date ? { dueDate: existingCurrent.due_date, today: todayIso } : undefined,
    )
    currentPayment = {
      paymentId: existingCurrent.id,
      period: existingCurrent.period,
      amount: resolved.amount,
      paidAmount: resolved.paidAmount,
      remaining: resolved.remaining,
      currency: existingCurrent.currency,
      status: resolved.status,
      dueDate: existingCurrent.due_date,
      paidAt: existingCurrent.paid_at,
    }
  }
  else {
    const status: PaymentStatus = tuition.waived ? 'waived' : 'unpaid'
    currentPayment = {
      paymentId: existingCurrent?.id ?? null,
      period: currentPeriod,
      amount: tuition.netAmount,
      paidAmount: 0,
      remaining: tuition.netAmount,
      currency: existingCurrent?.currency || (detail.student.classes.length > 0 ? summed.currency : (settings.default_currency || 'USD')),
      status,
      dueDate: existingCurrent?.due_date ?? null,
      paidAt: null,
    }
  }

  return {
    student: {
      ...detail.student,
      notes: null,
    },
    currentMonth,
    academicYear: settings.academic_year,
    currentPayment,
    receipts: detail.receipts,
    otherInvoices: detail.payments
      .filter(payment => payment.period.slice(0, 7) !== currentMonth)
      .map((payment) => {
        const resolved = resolvePaymentState(
          payment.amount,
          payment.paid_amount,
          payment.status,
          payment.due_date ? { dueDate: payment.due_date, today: todayIso } : undefined,
        )
        return {
          id: payment.id,
          period: payment.period,
          amount: resolved.amount,
          paid_amount: resolved.paidAmount,
          currency: payment.currency,
          status: resolved.status,
          due_date: payment.due_date,
        }
      }),
    paymentQrUrl: settings.payment_qr_url,
    schoolName: settings.school_name,
    paywayEnabled: Boolean(opts.paywayEnabled),
    paywaySandbox: Boolean(opts.paywaySandbox),
  }
}
