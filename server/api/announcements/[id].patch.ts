import { updateAnnouncementSchema } from '#shared/schemas/announcements'
import { updateAnnouncement } from '../../services/announcements.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateAnnouncementSchema)
  const res = await updateAnnouncement(createSupabaseAdmin(event), id, body)
  publishRealtimeTopics(event, ['announcements'])
  return res
})
