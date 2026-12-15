import type { ClassEnrollmentRequestStatus } from '#shared/types/domain'
import { listClassEnrollmentRequests } from '~~/server/services/classRequests.service'

const VALID_STATUSES = new Set<string>(['pending', 'approved', 'rejected', 'cancelled', 'all'])

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const supabase = createSupabaseAdmin(event)
  const query = getQuery(event)
  const rawStatus = typeof query.status === 'string' ? query.status.trim() : 'all'
  const status = (VALID_STATUSES.has(rawStatus) ? rawStatus : 'all') as ClassEnrollmentRequestStatus | 'all'

  return await listClassEnrollmentRequests(supabase, { status })
})
