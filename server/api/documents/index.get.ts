/**
 * GET /api/documents
 * Lists uploaded class documents newest first (metadata only).
 * Accessible to approved admins and students.
 */
export default defineEventHandler(async (event) => {
  await requireUser(event)
  const supabase = createSupabaseAdmin(event)

  const { data, error } = await supabase
    .from('documents')
    .select('id, title, description, mime_type, size_bytes, created_at')
    .order('created_at', { ascending: false })

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data ?? []
})
