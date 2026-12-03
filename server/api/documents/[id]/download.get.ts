import { createDocumentDownloadUrl } from '../../../services/documents.service'

export default defineEventHandler(async (event) => {
  await requireUser(event)
  const id = parseUuidParam(event, 'id')
  return createDocumentDownloadUrl(createSupabaseAdmin(event), id)
})
