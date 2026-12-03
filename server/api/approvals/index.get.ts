import { listApprovals } from '../../services/approvals.service'

export default defineEventHandler(async (event) => {
  const currentUser = await requireUser(event, { roles: ['admin'] })
  return listApprovals(createSupabaseAdmin(event), currentUser.userId)
})
