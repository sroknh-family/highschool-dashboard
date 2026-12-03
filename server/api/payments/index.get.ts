/**
 * GET /api/payments?month=YYYY-MM
 * Returns monthly payment status for all active students + monthly collected total. Admin only.
 */
import { z } from 'zod'

const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'Invalid month (YYYY-MM)')

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })

  const query = getQuery(event)
  const rawMonth = query.month ? String(query.month) : new Date().toISOString().slice(0, 7)
  const parsedMonth = monthSchema.safeParse(rawMonth)
  if (!parsedMonth.success) {
    throw createError({ statusCode: 400, message: parsedMonth.error.issues[0]?.message || 'Invalid month' })
  }

  const month = parsedMonth.data
  const period = `${month}-01`
  const supabase = createSupabaseAdmin(event)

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
    const status = (existing?.status || 'unpaid') as 'paid' | 'unpaid'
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
})
