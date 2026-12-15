import { createClassRequestSchema } from '#shared/schemas/classRequests'
import { createClassEnrollmentRequest } from '~~/server/services/classRequests.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  enforceRateLimit(event, 'class-req-post', 20, 10 * 60 * 1000)
  const user = await requireUser(event, { roles: ['student'] })
  const body = await parseBody(event, createClassRequestSchema)
  const supabase = createSupabaseAdmin(event)

  const created = await createClassEnrollmentRequest(supabase, user.userId, body)
  publishRealtimeTopics(event, ['approvals', 'students'], { targetUserId: user.userId })
  const config = useRuntimeConfig(event)
  runInBackground(event, notifyAdminsClassRequest(config.telegramBotToken, supabase, created))
  return created
})
