import { deleteAnnouncement } from '../../services/announcements.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  return deleteAnnouncement(createSupabaseAdmin(event), id)
})
