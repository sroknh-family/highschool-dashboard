import { listDocumentFolders } from '../../services/documentFolders.service'
import { getStudentAccessScopeForUser } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const supabase = createSupabaseAdmin(event)
  const scope = user.role === 'admin'
    ? null
    : await getStudentAccessScopeForUser(supabase, user.userId)

  return listDocumentFolders(supabase, {
    allowedClassIds: scope ? scope.classIds : null,
    allowedGrades: scope ? scope.grades : null,
  })
})
