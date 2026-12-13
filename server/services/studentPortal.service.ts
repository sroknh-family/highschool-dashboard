import type { PaymentStatus, StudentPortalMeDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolvePaymentState } from '#shared/schemas/payments'
import { calculateEffectiveTuition } from '#shared/utils/tuition'
import { createError } from 'h3'
import { getSchoolSettings } from './settings.service'
import { getStudentDetail } from './students.service'

export async function getStudentPortalMe(
  supabase: SupabaseClient,
  appUserId: string,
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

  if (!studentLookup.data) {
    return {
      student: null,
      currentMonth,
      currentPayment: null,
      receipts: [],
      attendance: {
        summary: { present: 0, late: 0, absent: 0, total: 0, rate: 0 },
        records: [],
      },
      paymentQrUrl: settings.payment_qr_url,
      schoolName: settings.school_name,
    }
  }

  const detail = await getStudentDetail(supabase, studentLookup.data.id)
  const existingCurrent = detail.payments.find(p => p.period.slice(0, 7) === currentMonth)

  let currentPayment: StudentPortalMeDTO['currentPayment']
  if (existingCurrent) {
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
    const tuition = calculateEffectiveTuition({
      classPrice: detail.student.classInfo?.price ?? 0,
      customFeeOverride: detail.student.custom_fee_override,
      discountAmount: detail.student.discount_amount,
      isFreeTuition: detail.student.is_free_tuition,
    })
    const status: PaymentStatus = tuition.waived ? 'waived' : 'unpaid'
    currentPayment = {
      paymentId: null,
      period: currentPeriod,
      amount: tuition.netAmount,
      paidAmount: 0,
      remaining: tuition.netAmount,
      currency: detail.student.classInfo?.currency || settings.default_currency || 'USD',
      status,
      dueDate: null,
      paidAt: null,
    }
  }

  return {
    student: detail.student,
    currentMonth,
    currentPayment,
    receipts: detail.receipts,
    attendance: detail.attendance,
    paymentQrUrl: settings.payment_qr_url,
    schoolName: settings.school_name,
  }
}
