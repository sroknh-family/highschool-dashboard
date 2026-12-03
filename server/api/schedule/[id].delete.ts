/**
 * DELETE /api/schedule/:id
 * Deletes a weekly schedule slot. Admin only.
 */
export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')

  const supabase = createSupabaseAdmin(event)
  const { error } = await supabase
    .from('class_schedule')
    .delete()
    .eq('id', id)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
})
