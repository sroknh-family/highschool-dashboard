import type { UpsertPaymentInput } from '#shared/schemas/payments'
import type { PaymentsMonthDTO, PaymentStatus } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

export async function getPaymentsByMonth(
  supabase: SupabaseClient,
  month: string,
): Promise<PaymentsMonthDTO> {
  const period = `${month}-01`

  const [studentsRes, paymentsRes] = await Promise.all([
    supabase
      .from('students')
      .select('id, full_name, active')
      .eq('active', true)
      .order('full_name', { ascending: true }),
    supabase
      .from('payments')
      .select('id, student_id, amount, currency, status, paid_at, note')
      .eq('period', period),
  ])

  if (studentsRes.error)
    throw createError({ statusCode: 500, message: studentsRes.error.message })
  if (paymentsRes.error)
    throw createError({ statusCode: 500, message: paymentsRes.error.message })

  const byStudent = new Map((paymentsRes.data ?? []).map(p => [p.student_id, p]))

  let monthlyTotalPaid = 0
  const items = (studentsRes.data ?? []).map((student) => {
    const existing = byStudent.get(student.id)
    const amount = existing ? Number(existing.amount) : 80
    const status = (existing?.status || 'unpaid') as PaymentStatus
    if (status === 'paid') {
      monthlyTotalPaid += Number.isFinite(amount) ? amount : 0
    }
    return {
      paymentId: existing?.id ?? null,
      studentId: student.id,
      fullName: student.full_name,
      amount: Number.isFinite(amount) ? amount : 80,
      currency: existing?.currency || 'USD',
      status,
      paidAt: existing?.paid_at ?? null,
      note: existing?.note ?? '',
    }
  })

  return {
    month,
    period,
    monthlyTotalPaid,
    items,
  }
}

export async function upsertPayment(supabase: SupabaseClient, input: UpsertPaymentInput) {
  const period = `${input.month}-01`

  const { data, error } = await supabase
    .from('payments')
    .upsert(
      {
        student_id: input.studentId,
        period,
        amount: input.amount,
        currency: input.currency,
        status: input.status,
        paid_at: input.status === 'paid' ? new Date().toISOString() : null,
        note: input.note || null,
      },
      { onConflict: 'student_id,period' },
    )
    .select('id, student_id, period, amount, currency, status, paid_at, note')
    .single()

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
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
