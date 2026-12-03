import { deletePayment } from '../../services/payments.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const paymentId = parseUuidParam(event, 'id')
  return deletePayment(createSupabaseAdmin(event), paymentId)
})
