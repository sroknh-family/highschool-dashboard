/**
 * DELETE /api/documents/:id
 * Deletes a document from both private Supabase Storage and `public.documents`. Admin only.
 */
export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')

  const supabase = createSupabaseAdmin(event)

  const { data: doc, error: lookupError } = await supabase
    .from('documents')
    .select('id, storage_path')
    .eq('id', id)
    .maybeSingle()

  if (lookupError)
    throw createError({ statusCode: 500, message: lookupError.message })
  if (!doc)
    throw createError({ statusCode: 404, message: 'Document not found' })

  if (doc.storage_path) {
    const { error: storageError } = await supabase.storage
      .from('documents')
      .remove([doc.storage_path])

    if (storageError) {
      throw createError({ statusCode: 500, message: `Storage delete failed: ${storageError.message}` })
    }
  }

  const { error: dbError } = await supabase
    .from('documents')
    .delete()
    .eq('id', id)

  if (dbError) {
    throw createError({ statusCode: 500, message: dbError.message })
  }

  return { ok: true }
})
