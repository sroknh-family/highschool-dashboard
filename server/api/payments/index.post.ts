import { upsertPaymentSchema } from '#shared/schemas/payments'
import { upsertPayment } from '../../services/payments.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, upsertPaymentSchema)
  return upsertPayment(createSupabaseAdmin(event), body)
})
