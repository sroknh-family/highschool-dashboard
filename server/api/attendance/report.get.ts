import { attendanceMonthSchema } from '#shared/schemas/attendance'
import { z } from 'zod'
import { getAttendanceReport } from '../../services/attendance.service'

const classIdFilterSchema = z.string().uuid().optional()

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const query = getQuery(event)
  const rawMonth = query.month ? String(query.month) : new Date().toISOString().slice(0, 7)
  const parsedMonth = attendanceMonthSchema.safeParse(rawMonth)
  if (!parsedMonth.success) {
    throw createError({ statusCode: 400, message: parsedMonth.error.issues[0]?.message || 'Invalid month' })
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

  return getAttendanceReport(createSupabaseAdmin(event), parsedMonth.data, classId)
})
