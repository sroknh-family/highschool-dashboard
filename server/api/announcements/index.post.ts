import { createAnnouncementSchema } from '#shared/schemas/announcements'
import { createAnnouncement } from '../../services/announcements.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createAnnouncementSchema)
  const res = await createAnnouncement(createSupabaseAdmin(event), user.userId, body)
  publishRealtimeTopics(event, ['announcements'])
  return res
})
