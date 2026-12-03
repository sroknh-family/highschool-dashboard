/**
 * DELETE /api/payments/:id
 * Deletes a payment record by ID. Admin only.
 */
export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const paymentId = parseUuidParam(event, 'id')

  const supabase = createSupabaseAdmin(event)
  const { error } = await supabase
    .from('payments')
    .delete()
    .eq('id', paymentId)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
})
