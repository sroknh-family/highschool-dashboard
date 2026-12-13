import { upsertPaymentSchema } from '#shared/schemas/payments'
import { upsertPayment } from '../../services/payments.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, upsertPaymentSchema)
  const supabase = createSupabaseAdmin(event)

  const { data: actor } = await supabase
    .from('app_users')
    .select('name, username')
    .eq('id', user.userId)
    .maybeSingle()

  const issuedByName = actor?.name || (actor?.username ? `@${actor.username}` : 'Admin')
  const res = await upsertPayment(supabase, body, {
    recordedById: user.userId,
    issuedByName,
  })
  publishRealtimeTopics(event, ['payments'])
  return res
})
