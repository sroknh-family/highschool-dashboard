/**
 * GET /api/approvals
 * Lists all Telegram users (pending first) and all student records so an admin
 * can approve/reject users and link student users to their student profile.
 */
export default defineEventHandler(async (event) => {
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const supabase = createSupabaseAdmin(event)

  const [usersRes, studentsRes] = await Promise.all([
    supabase
      .from('app_users')
      .select('id, telegram_id, name, username, photo_url, role, status, created_at, last_login_at, approved_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('students')
      .select('id, full_name, active, app_user_id')
      .order('full_name', { ascending: true }),
  ])

  if (usersRes.error) {
    throw createError({ statusCode: 500, message: usersRes.error.message })
  }
  if (studentsRes.error) {
    throw createError({ statusCode: 500, message: studentsRes.error.message })
  }

  const statusOrder: Record<string, number> = { pending: 0, approved: 1, rejected: 2 }
  const users = [...(usersRes.data ?? [])].sort((a, b) => {
    const diff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9)
    if (diff !== 0)
      return diff
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  })

  return {
    currentUserId: currentUser.userId,
    users,
    students: studentsRes.data ?? [],
  }
})
