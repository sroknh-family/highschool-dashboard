import type { UserRole } from '#shared/types/domain'
import { getLivePulse } from '../../services/live.service'

/**
 * GET /api/live/pulse
 *
 * Returns lightweight RBAC-scoped table revision hashes so web and mobile
 * clients detect remote changes in ~3-4s and only refetch what actually changed.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  setHeader(event, 'Cache-Control', 'no-store')
  return getLivePulse(createSupabaseAdmin(event), user.role as UserRole, user.userId)
})
