import { listDocuments } from '../../services/documents.service'
import { getStudentClassIdsForUser } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const query = getQuery(event)
  const supabase = createSupabaseAdmin(event)
  const allowedClassIds = user.role === 'admin'
    ? null
    : await getStudentClassIdsForUser(supabase, user.userId)

  return listDocuments(supabase, {
    q: query.q ? String(query.q) : undefined,
    category: query.category ? String(query.category) : undefined,
    classId: query.classId ? String(query.classId) : undefined,
    allowedClassIds,
  })
})
