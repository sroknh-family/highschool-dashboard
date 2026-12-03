/**
 * GET /api/students/:id
 * Returns a single student's profile, attendance history, and payment history. Admin only.
 */
export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  const supabase = createSupabaseAdmin(event)

  const [studentRes, attendanceRes, paymentsRes] = await Promise.all([
    supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, created_at, app_users(id, name, username, status)')
      .eq('id', studentId)
      .maybeSingle(),
    supabase
      .from('attendance')
      .select('id, status, class_sessions(id, session_date, topic)')
      .eq('student_id', studentId),
    supabase
      .from('payments')
      .select('id, period, amount, currency, status, paid_at, note')
      .eq('student_id', studentId)
      .order('period', { ascending: false }),
  ])

  if (studentRes.error)
    throw createError({ statusCode: 500, message: studentRes.error.message })
  if (!studentRes.data)
    throw createError({ statusCode: 404, message: 'Student not found' })

  const linked = Array.isArray(studentRes.data.app_users)
    ? studentRes.data.app_users[0]
    : studentRes.data.app_users

  const attendanceHistory = (attendanceRes.data ?? [])
    .map((row) => {
      const session = Array.isArray(row.class_sessions) ? row.class_sessions[0] : row.class_sessions
      return {
        id: row.id,
        status: row.status,
        sessionDate: session?.session_date ?? '',
        topic: session?.topic ?? '',
      }
    })
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))

  return {
    student: {
      id: studentRes.data.id,
      full_name: studentRes.data.full_name,
      contact: studentRes.data.contact,
      active: studentRes.data.active,
      app_user_id: studentRes.data.app_user_id,
      created_at: studentRes.data.created_at,
      linkedUser: linked ?? null,
    },
    attendanceHistory,
    payments: paymentsRes.data ?? [],
  }
})
