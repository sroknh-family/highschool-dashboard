import { formatClassDisplayName } from '#shared/constants/content'
import { reviewClassRequestSchema } from '#shared/schemas/classRequests'
import { reviewClassEnrollmentRequest } from '~~/server/services/classRequests.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const admin = await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const body = await parseBody(event, reviewClassRequestSchema)
  const supabase = createSupabaseAdmin(event)

  const updated = await reviewClassEnrollmentRequest(supabase, admin.userId, id, body)
  publishRealtimeTopics(event, ['approvals', 'students', 'payments', 'classes', 'documents', 'announcements'], {
    targetUserId: updated.app_user_id,
  })

  const config = useRuntimeConfig(event)
  const classLabel = updated.classInfo ? formatClassDisplayName(updated.classInfo) : 'your requested class'
  const dmText = body.status === 'approved'
    ? `✅ You have been enrolled in ${classLabel}. Open Class Manager to view your class materials & tuition.`
    : `❌ Your application to join ${classLabel} was not approved. You can apply to another class in the portal.`
  runInBackground(event, notifyStudentDecision(config.telegramBotToken, supabase, updated.app_user_id, dmText))

  return updated
})
