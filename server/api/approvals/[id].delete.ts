import { deleteAppUser } from '../../services/approvals.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const targetUserId = parseUuidParam(event, 'id')
  return deleteAppUser(createSupabaseAdmin(event), currentUser.userId, targetUserId)
})
