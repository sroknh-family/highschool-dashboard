import { saveAttendanceSchema } from '#shared/schemas/attendance'
import { saveAttendance } from '../../services/attendance.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, saveAttendanceSchema)
  const res = await saveAttendance(createSupabaseAdmin(event), body, user.userId)
  publishRealtimeTopics(event, ['attendance'])
  return res
})
