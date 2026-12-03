import { paymentMonthSchema } from '#shared/schemas/payments'
import { getPaymentsByMonth } from '../../services/payments.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })

  const query = getQuery(event)
  const rawMonth = query.month ? String(query.month) : new Date().toISOString().slice(0, 7)
  const parsed = paymentMonthSchema.safeParse(rawMonth)
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid month' })
  }

  return getPaymentsByMonth(createSupabaseAdmin(event), parsed.data)
})
