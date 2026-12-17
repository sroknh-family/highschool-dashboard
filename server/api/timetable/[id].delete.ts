import { deleteTimetableEvent } from '../../services/timetable.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  return deleteTimetableEvent(createSupabaseAdmin(event), user.userId, id)
})
