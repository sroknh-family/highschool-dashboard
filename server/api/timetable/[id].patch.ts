import { updateTimetableEventSchema } from '#shared/schemas/timetable'
import { updateTimetableEvent } from '../../services/timetable.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateTimetableEventSchema)
  const updated = await updateTimetableEvent(createSupabaseAdmin(event), user.userId, id, body)
  publishRealtimeTopics(event, ['timetable'], { targetUserId: user.userId })
  return updated
})
