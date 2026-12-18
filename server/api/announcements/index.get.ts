import { listAnnouncements } from '../../services/announcements.service'
import { getStudentClassIdsForUser } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const query = getQuery(event)
  const supabase = createSupabaseAdmin(event)
  const allowedClassIds = user.role === 'admin'
    ? null
    : await getStudentClassIdsForUser(supabase, user.userId)

  return listAnnouncements(supabase, {
    includeDrafts: user.role === 'admin',
    q: query.q ? String(query.q) : undefined,
    category: query.category ? String(query.category) : undefined,
    classId: query.classId ? String(query.classId) : undefined,
    allowedClassIds,
  })
})
