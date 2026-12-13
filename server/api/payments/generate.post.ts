import { generateInvoicesSchema } from '#shared/schemas/payments'
import { generateMonthlyInvoices } from '../../services/payments.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, generateInvoicesSchema)
  const res = await generateMonthlyInvoices(createSupabaseAdmin(event), body.month, {
    recordedById: user.userId,
  })
  publishRealtimeTopics(event, ['payments'])
  return res
})
