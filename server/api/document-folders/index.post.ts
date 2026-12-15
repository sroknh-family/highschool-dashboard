import { createDocumentFolderSchema } from '#shared/schemas/documents'
import { createDocumentFolder } from '../../services/documentFolders.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createDocumentFolderSchema)
  const res = await createDocumentFolder(createSupabaseAdmin(event), body, user.userId)
  publishRealtimeTopics(event, ['documents'])
  return res
})
