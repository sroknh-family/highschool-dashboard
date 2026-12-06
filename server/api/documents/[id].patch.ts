import { updateDocumentSchema } from '#shared/schemas/documents'
import { updateDocument } from '../../services/documents.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateDocumentSchema)
  const res = await updateDocument(createSupabaseAdmin(event), id, body)
  publishRealtimeTopics(event, ['documents', 'classes'])
  return res
})
