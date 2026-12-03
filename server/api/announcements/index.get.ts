import { listAnnouncements } from '../../services/announcements.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const query = getQuery(event)
  return listAnnouncements(createSupabaseAdmin(event), {
    includeDrafts: user.role === 'admin',
    q: query.q ? String(query.q) : undefined,
    category: query.category ? String(query.category) : undefined,
  })
})
