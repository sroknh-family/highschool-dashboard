import { listDocuments } from '../../services/documents.service'

export default defineEventHandler(async (event) => {
  await requireUser(event)
  const query = getQuery(event)
  return listDocuments(createSupabaseAdmin(event), {
    q: query.q ? String(query.q) : undefined,
    category: query.category ? String(query.category) : undefined,
    classId: query.classId ? String(query.classId) : undefined,
  })
})
