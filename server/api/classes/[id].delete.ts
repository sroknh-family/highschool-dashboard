import { deleteClass } from '../../services/classes.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const res = await deleteClass(createSupabaseAdmin(event), id)
  publishRealtimeTopics(event, ['classes', 'documents', 'students', 'payments', 'announcements'])
  return res
})
