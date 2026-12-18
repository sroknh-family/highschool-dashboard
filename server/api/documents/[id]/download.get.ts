import { createDocumentDownloadUrl } from '../../../services/documents.service'
import { getStudentAccessScopeForUser } from '../../../services/students.service'

export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'doc-dl', 120, 60 * 1000)
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const id = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const redirect = query.redirect === '1' || query.redirect === 'true'
  const inline = query.inline === '1' || query.inline === 'true'
  const supabase = createSupabaseAdmin(event)
  const scope = user.role === 'admin'
    ? null
    : await getStudentAccessScopeForUser(supabase, user.userId)

  const result = await createDocumentDownloadUrl(supabase, id, {
    inline,
    allowedClassIds: scope ? scope.classIds : null,
    allowedGrades: scope ? scope.grades : null,
  })
  setHeader(event, 'Cache-Control', 'no-store')

  if (redirect) {
    return sendRedirect(event, result.url, 302)
  }

  return result
})
