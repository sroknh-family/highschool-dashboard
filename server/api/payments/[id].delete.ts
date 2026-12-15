import { deletePayment } from '../../services/payments.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const paymentId = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const force = query.force === '1' || query.force === 'true'
  const supabase = createSupabaseAdmin(event)

  let targetUserId: string | null = null
  try {
    const { data: payRow } = await supabase
      .from('payments')
      .select('student_id')
      .eq('id', paymentId)
      .maybeSingle()

    if (payRow?.student_id) {
      const { data: stuRow } = await supabase
        .from('students')
        .select('app_user_id')
        .eq('id', payRow.student_id)
        .maybeSingle()
      targetUserId = stuRow?.app_user_id ?? null
    }
  }
  catch {
    targetUserId = null
  }

  const res = await deletePayment(supabase, paymentId, { force })
  publishRealtimeTopics(event, ['payments'], targetUserId ? { targetUserId } : {})
  return res
})
