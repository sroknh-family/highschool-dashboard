/**
 * GET /api/announcements
 * Lists announcements (pinned first, newest first).
 * Approved students only see `published = true`; admins see all.
 */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const supabase = createSupabaseAdmin(event)

  let query = supabase
    .from('announcements')
    .select('id, title, body, pinned, published, created_at')
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: false })

  if (user.role !== 'admin') {
    query = query.eq('published', true)
  }

  const { data, error } = await query
  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data ?? []
})
