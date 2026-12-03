import { patchApprovalSchema } from '#shared/schemas/approvals'
import { updateApproval } from '../../services/approvals.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const targetUserId = parseUuidParam(event, 'id')
  const body = await parseBody(event, patchApprovalSchema)
  return updateApproval(createSupabaseAdmin(event), currentUser.userId, targetUserId, body)
})
