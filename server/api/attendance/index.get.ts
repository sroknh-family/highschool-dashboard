import { attendanceDateSchema } from '#shared/schemas/attendance'
import { z } from 'zod'
import { getAttendanceByDate } from '../../services/attendance.service'

const classIdFilterSchema = z.string().uuid().optional()

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const query = getQuery(event)
  const rawDate = query.date ? String(query.date) : new Date().toISOString().slice(0, 10)
  const parsedDate = attendanceDateSchema.safeParse(rawDate)
  if (!parsedDate.success) {
    throw createError({ statusCode: 400, message: parsedDate.error.issues[0]?.message || 'Invalid date' })
  }

  let classId: string | null = null
  const rawClassId = query.classId ? String(query.classId) : ''
  if (rawClassId && rawClassId !== 'all') {
    const parsedClass = classIdFilterSchema.safeParse(rawClassId)
    if (!parsedClass.success) {
      throw createError({ statusCode: 400, message: 'Invalid classId' })
    }
    classId = parsedClass.data ?? null
  }

  return getAttendanceByDate(createSupabaseAdmin(event), parsedDate.data, classId)
})
