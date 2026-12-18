import { listClasses } from '../../services/classes.service'
import { getStudentClassIdsForUser } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const query = getQuery(event)
  const supabase = createSupabaseAdmin(event)
  const allowedClassIds = user.role === 'admin'
    ? null
    : await getStudentClassIdsForUser(supabase, user.userId)

  return listClasses(supabase, {
    activeOnly: user.role !== 'admin',
    q: query.q ? String(query.q) : undefined,
    allowedClassIds,
    hideStudentCounts: user.role !== 'admin',
  })
})
