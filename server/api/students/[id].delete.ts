/**
 * DELETE /api/students/:id
 * Deletes a student record (cascades to attendance and payments). Admin only.
 */
export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')

  const supabase = createSupabaseAdmin(event)
  const { error } = await supabase
    .from('students')
    .delete()
    .eq('id', studentId)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
})
