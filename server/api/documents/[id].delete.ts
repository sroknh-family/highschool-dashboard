import { deleteDocument } from '../../services/documents.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const res = await deleteDocument(createSupabaseAdmin(event), id)
  publishRealtimeTopics(event, ['documents', 'classes'])
  return res
})
