import { getStudentPortalMe } from '../../services/studentPortal.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['student'] })
  return getStudentPortalMe(createSupabaseAdmin(event), user.userId)
})
