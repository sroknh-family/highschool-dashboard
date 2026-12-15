import { updateDocumentFolderSchema } from '#shared/schemas/documents'
import { updateDocumentFolder } from '../../services/documentFolders.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateDocumentFolderSchema)
  const res = await updateDocumentFolder(createSupabaseAdmin(event), id, body)
  publishRealtimeTopics(event, ['documents'])
  return res
})
