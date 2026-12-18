import type { StudentClassCatalogDTO } from '#shared/types/domain'
import { listClasses } from '~~/server/services/classes.service'
import { listClassEnrollmentRequests } from '~~/server/services/classRequests.service'

export default defineEventHandler(async (event): Promise<StudentClassCatalogDTO> => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const supabase = createSupabaseAdmin(event)

  const [availableClasses, requests] = await Promise.all([
    listClasses(supabase, { activeOnly: true, hideStudentCounts: user.role !== 'admin' }),
    listClassEnrollmentRequests(supabase, { appUserId: user.userId }),
  ])

  return {
    availableClasses,
    requests,
  }
})
