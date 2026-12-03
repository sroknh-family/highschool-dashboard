/**
 * GET /api/admin/summary
 * Returns today's attendance summary, monthly unpaid count, pending approvals,
 * and the latest published announcement. Admin only.
 */
export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })

  const supabase = createSupabaseAdmin(event)
  const todayDate = new Date().toISOString().slice(0, 10)
  const monthPrefix = todayDate.slice(0, 7)
  const monthPeriod = `${monthPrefix}-01`

  const [
    studentsRes,
    sessionRes,
    paymentsRes,
    pendingRes,
    announcementRes,
  ] = await Promise.all([
    supabase.from('students').select('id').eq('active', true),
    supabase.from('class_sessions').select('id, topic').eq('session_date', todayDate).maybeSingle(),
    supabase.from('payments').select('student_id, amount, status').eq('period', monthPeriod),
    supabase.from('app_users').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase
      .from('announcements')
      .select('id, title, body, pinned, created_at')
      .eq('published', true)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const activeIds = new Set((studentsRes.data ?? []).map(s => s.id))
  const totalActiveStudents = activeIds.size

  let presentCount = 0
  let lateCount = 0
  let absentCount = 0

  if (sessionRes.data?.id) {
    const { data: attRows } = await supabase
      .from('attendance')
      .select('student_id, status')
      .eq('session_id', sessionRes.data.id)

    for (const row of attRows ?? []) {
      if (!activeIds.has(row.student_id))
        continue
      if (row.status === 'present')
        presentCount++
      else if (row.status === 'late')
        lateCount++
      else if (row.status === 'absent')
        absentCount++
    }
  }

  const paidStudentIds = new Set<string>()
  let monthlyTotalPaid = 0
  for (const p of paymentsRes.data ?? []) {
    if (p.status === 'paid') {
      paidStudentIds.add(p.student_id)
      monthlyTotalPaid += Number(p.amount) || 0
    }
  }

  let unpaidCount = 0
  for (const id of activeIds) {
    if (!paidStudentIds.has(id))
      unpaidCount++
  }

  return {
    todayDate,
    hasSessionToday: Boolean(sessionRes.data?.id),
    presentCount,
    lateCount,
    absentCount,
    totalActiveStudents,
    unpaidCount,
    unpaidMonth: monthPrefix,
    monthlyTotalPaid,
    pendingApprovals: pendingRes.count ?? 0,
    latestAnnouncement: announcementRes.data ?? null,
  }
})
