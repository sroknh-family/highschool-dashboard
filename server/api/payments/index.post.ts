/**
 * POST /api/payments
 * Upserts a student's monthly payment record (mark paid/unpaid, amount, note). Admin only.
 */
import { z } from 'zod'

const upsertPaymentSchema = z.object({
  studentId: uuidSchema,
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Invalid month (YYYY-MM)'),
  amount: z.number().min(0).max(100000),
  currency: z.string().trim().min(1).max(10).default('USD'),
  status: z.enum(['paid', 'unpaid']),
  note: z.string().trim().max(300).nullable().optional(),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, upsertPaymentSchema)

  const period = `${body.month}-01`
  const supabase = createSupabaseAdmin(event)

  const { data, error } = await supabase
    .from('payments')
    .upsert(
      {
        student_id: body.studentId,
        period,
        amount: body.amount,
        currency: body.currency,
        status: body.status,
        paid_at: body.status === 'paid' ? new Date().toISOString() : null,
        note: body.note || null,
      },
      { onConflict: 'student_id,period' },
    )
    .select('id, student_id, period, amount, currency, status, paid_at, note')
    .single()

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
})
