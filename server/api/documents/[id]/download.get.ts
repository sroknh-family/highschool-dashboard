import { createDocumentDownloadUrl } from '../../../services/documents.service'

export default defineEventHandler(async (event) => {
  await requireUser(event)
  const id = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const redirect = query.redirect === '1' || query.redirect === 'true'
  const inline = query.inline === '1' || query.inline === 'true'

  const result = await createDocumentDownloadUrl(createSupabaseAdmin(event), id, { inline })
  setHeader(event, 'Cache-Control', 'no-store')

  if (redirect) {
    return sendRedirect(event, result.url, 302)
  }

  return result
})
