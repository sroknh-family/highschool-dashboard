/**
 * DELETE /api/approvals/:id
 * Deletes a Telegram user record (useful for removing test accounts).
 * Prevents deleting the currently signed-in admin.
 */
export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const targetUserId = parseUuidParam(event, 'id')

  if (targetUserId === currentUser.userId) {
    throw createError({ statusCode: 400, message: 'You cannot delete your own account.' })
  }

  const supabase = createSupabaseAdmin(event)

  // Clear optional foreign keys before deleting app_users
  await Promise.all([
    supabase.from('students').update({ app_user_id: null }).eq('app_user_id', targetUserId),
    supabase.from('app_users').update({ approved_by: null }).eq('approved_by', targetUserId),
    supabase.from('documents').update({ uploaded_by: null }).eq('uploaded_by', targetUserId),
    supabase.from('announcements').update({ created_by: null }).eq('created_by', targetUserId),
  ])

  const { error } = await supabase
    .from('app_users')
    .delete()
    .eq('id', targetUserId)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
})
