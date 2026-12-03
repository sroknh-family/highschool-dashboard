import { saveAttendanceSchema } from '#shared/schemas/attendance'
import { saveAttendanceBulk } from '../../services/attendance.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, saveAttendanceSchema)
  return saveAttendanceBulk(createSupabaseAdmin(event), body)
})
