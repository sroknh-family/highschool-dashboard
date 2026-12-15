import { patchApprovalSchema } from '#shared/schemas/approvals'
import { updateApproval } from '../../services/approvals.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const targetUserId = parseUuidParam(event, 'id')
  const body = await parseBody(event, patchApprovalSchema)
  const supabase = createSupabaseAdmin(event)
  const res = await updateApproval(supabase, currentUser.userId, targetUserId, body)
  publishRealtimeTopics(event, ['approvals', 'students', 'payments', 'classes', 'documents', 'announcements'], {
    targetUserId,
    authChanged: Boolean(body.status !== undefined || body.role !== undefined),
  })

  if (body.status === 'approved' || body.status === 'rejected') {
    const config = useRuntimeConfig(event)
    const msg = body.status === 'approved'
      ? (body.role === 'admin'
          ? '👑 Your Class Manager account has been approved as Admin.'
          : '✅ Your Class Manager account is approved! Open the portal to apply for your class.')
      : '❌ Your Class Manager access request was rejected by the teacher.'
    runInBackground(event, notifyStudentDecision(config.telegramBotToken, supabase, targetUserId, msg))
  }

  return res
})
