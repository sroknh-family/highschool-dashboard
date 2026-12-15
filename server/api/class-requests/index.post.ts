import { createClassRequestSchema } from '#shared/schemas/classRequests'
import { createClassEnrollmentRequest } from '~~/server/services/classRequests.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['student'] })
  const body = await parseBody(event, createClassRequestSchema)
  const supabase = createSupabaseAdmin(event)

  const created = await createClassEnrollmentRequest(supabase, user.userId, body)
  publishRealtimeTopics(event, ['approvals', 'classes'])
  const config = useRuntimeConfig(event)
  void notifyAdminsClassRequest(config.telegramBotToken, supabase, created)
  return created
})
