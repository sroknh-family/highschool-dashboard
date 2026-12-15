import { createDocumentDownloadUrl } from '../../../../services/documents.service'

export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'public-doc-dl', 60, 60 * 1000)
  const id = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const redirect = query.redirect === '1' || query.redirect === 'true'
  const inline = query.inline === '1' || query.inline === 'true'
  const supabase = createSupabaseAdmin(event)

  const result = await createDocumentDownloadUrl(supabase, id, {
    inline,
    publicOnly: true,
  })
  setHeader(event, 'Cache-Control', 'no-store')

  if (redirect) {
    return sendRedirect(event, result.url, 302)
  }

  return result
})
