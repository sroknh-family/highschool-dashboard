/**
 * GET /api/students
 * Returns all students with optional linked Telegram user metadata. Admin only.
 */
export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const query = getQuery(event)
  const search = String(query.q || '').trim().toLowerCase()

  const supabase = createSupabaseAdmin(event)
  const { data, error } = await supabase
    .from('students')
    .select('id, full_name, contact, active, app_user_id, created_at, app_users(id, name, username, status)')
    .order('active', { ascending: false })
    .order('full_name', { ascending: true })

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  const students = (data ?? []).map((row) => {
    const linked = Array.isArray(row.app_users) ? row.app_users[0] : row.app_users
    return {
      id: row.id,
      full_name: row.full_name,
      contact: row.contact,
      active: row.active,
      app_user_id: row.app_user_id,
      created_at: row.created_at,
      linkedUser: linked ?? null,
    }
  })

  if (!search)
    return students

  return students.filter((s) => {
    const nameMatch = s.full_name.toLowerCase().includes(search)
    const contactMatch = (s.contact || '').toLowerCase().includes(search)
    const tgMatch = (s.linkedUser?.username || '').toLowerCase().includes(search)
    return nameMatch || contactMatch || tgMatch
  })
})
