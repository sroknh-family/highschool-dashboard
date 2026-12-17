import { createTimetableEventSchema } from '#shared/schemas/timetable'
import { createTimetableEvent } from '../../services/timetable.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createTimetableEventSchema)
  return createTimetableEvent(createSupabaseAdmin(event), user.userId, body)
})
