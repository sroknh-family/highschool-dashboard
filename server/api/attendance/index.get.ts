/**
 * GET /api/attendance?date=YYYY-MM-DD
 * Returns the class session (if any) and attendance status for all active students. Admin only.
 */
import { z } from 'zod'

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date (YYYY-MM-DD)')

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })

  const query = getQuery(event)
  const rawDate = query.date ? String(query.date) : new Date().toISOString().slice(0, 10)
  const parsedDate = dateSchema.safeParse(rawDate)
  if (!parsedDate.success) {
    throw createError({ statusCode: 400, message: parsedDate.error.issues[0]?.message || 'Invalid date' })
  }
  const sessionDate = parsedDate.data

  const supabase = createSupabaseAdmin(event)

  const [studentsRes, sessionRes] = await Promise.all([
    supabase
      .from('students')
      .select('id, full_name, active')
      .eq('active', true)
      .order('full_name', { ascending: true }),
    supabase
      .from('class_sessions')
      .select('id, session_date, topic')
      .eq('session_date', sessionDate)
      .maybeSingle(),
  ])

  if (studentsRes.error)
    throw createError({ statusCode: 500, message: studentsRes.error.message })
  if (sessionRes.error)
    throw createError({ statusCode: 500, message: sessionRes.error.message })

  const statusMap = new Map<string, string>()
  if (sessionRes.data?.id) {
    const { data: attRows, error: attError } = await supabase
      .from('attendance')
      .select('student_id, status')
      .eq('session_id', sessionRes.data.id)

    if (attError)
      throw createError({ statusCode: 500, message: attError.message })

    for (const row of attRows ?? []) {
      statusMap.set(row.student_id, row.status)
    }
  }

  const records = (studentsRes.data ?? []).map(student => ({
    studentId: student.id,
    fullName: student.full_name,
    active: student.active,
    status: (statusMap.get(student.id) || 'present') as 'present' | 'absent' | 'late',
  }))

  return {
    sessionDate,
    sessionId: sessionRes.data?.id ?? null,
    topic: sessionRes.data?.topic ?? '',
    saved: Boolean(sessionRes.data?.id),
    records,
  }
})
