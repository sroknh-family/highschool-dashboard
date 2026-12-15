import { deleteDocumentFolder } from '../../services/documentFolders.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const res = await deleteDocumentFolder(createSupabaseAdmin(event), id)
  publishRealtimeTopics(event, ['documents'])
  return res
})
