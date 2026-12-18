import { listDocuments } from '../../services/documents.service'
import { getStudentAccessScopeForUser } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const query = getQuery(event)
  const supabase = createSupabaseAdmin(event)
  const scope = user.role === 'admin'
    ? null
    : await getStudentAccessScopeForUser(supabase, user.userId)

  return listDocuments(supabase, {
    q: query.q ? String(query.q) : undefined,
    category: query.category ? String(query.category) : undefined,
    classId: query.classId ? String(query.classId) : undefined,
    grade: query.grade ? String(query.grade) : undefined,
    academicYear: query.academicYear ? String(query.academicYear) : undefined,
    allowedClassIds: scope ? scope.classIds : null,
    allowedGrades: scope ? scope.grades : null,
  })
})
