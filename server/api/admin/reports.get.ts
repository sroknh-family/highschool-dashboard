import { reportQuerySchema } from '#shared/schemas/reports'
import { getFinancialReport } from '../../services/reports.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const query = getQuery(event)
  const parsed = reportQuerySchema.safeParse({
    from: query.from ? String(query.from) : undefined,
    to: query.to ? String(query.to) : undefined,
    classId: query.classId && query.classId !== 'all' ? String(query.classId) : undefined,
    studentId: query.studentId && query.studentId !== 'all' ? String(query.studentId) : undefined,
  })
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid report filter' })
  }

  return getFinancialReport(createSupabaseAdmin(event), parsed.data)
})
