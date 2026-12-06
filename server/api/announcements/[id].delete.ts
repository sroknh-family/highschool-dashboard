import { deleteAnnouncement } from '../../services/announcements.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const res = await deleteAnnouncement(createSupabaseAdmin(event), id)
  publishRealtimeTopics(event, ['announcements'])
  return res
})
