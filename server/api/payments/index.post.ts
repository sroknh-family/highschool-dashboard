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

  let targetUserId: string | null = null
  try {
    const { data: studentRow } = await supabase
      .from('students')
      .select('app_user_id')
      .eq('id', body.studentId)
      .maybeSingle()
    targetUserId = studentRow?.app_user_id ?? null
  }
  catch {
    targetUserId = null
  }

  publishRealtimeTopics(event, targetUserId ? ['payments', 'classes'] : ['payments'], targetUserId ? { targetUserId } : {})
  return res
})
