import { deleteDocument } from '../../services/documents.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  return deleteDocument(createSupabaseAdmin(event), id)
})
