import { getAdminSummary } from '../../services/summary.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  return getAdminSummary(createSupabaseAdmin(event))
})
