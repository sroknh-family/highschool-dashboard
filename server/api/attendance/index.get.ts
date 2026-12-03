import { attendanceDateSchema } from '#shared/schemas/attendance'
import { getAttendanceByDate } from '../../services/attendance.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })

  const query = getQuery(event)
  const rawDate = query.date ? String(query.date) : new Date().toISOString().slice(0, 10)
  const parsed = attendanceDateSchema.safeParse(rawDate)
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid date' })
  }

  return getAttendanceByDate(createSupabaseAdmin(event), parsed.data)
})
