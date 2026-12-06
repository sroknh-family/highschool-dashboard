import { createDocumentDownloadUrl } from '../../../services/documents.service'
import { getStudentClassIdsForUser } from '../../../services/students.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const id = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const redirect = query.redirect === '1' || query.redirect === 'true'
  const inline = query.inline === '1' || query.inline === 'true'
  const supabase = createSupabaseAdmin(event)
  const allowedClassIds = user.role === 'admin'
    ? null
    : await getStudentClassIdsForUser(supabase, user.userId)

  const result = await createDocumentDownloadUrl(supabase, id, {
    inline,
    allowedClassIds,
  })
  setHeader(event, 'Cache-Control', 'no-store')

  if (redirect) {
    return sendRedirect(event, result.url, 302)
  }

  return result
})
