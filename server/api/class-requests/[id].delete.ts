import { cancelClassEnrollmentRequest } from '~~/server/services/classRequests.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['student'] })
  const id = parseUuidParam(event, 'id')
  const supabase = createSupabaseAdmin(event)

  const cancelled = await cancelClassEnrollmentRequest(supabase, user.userId, id)
  publishRealtimeTopics(event, ['approvals', 'students'], { targetUserId: user.userId })
  return cancelled
})
