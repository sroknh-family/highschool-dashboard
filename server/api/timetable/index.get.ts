import { listTimetableEvents } from '../../services/timetable.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin'] })
  return listTimetableEvents(createSupabaseAdmin(event), user.userId)
})
