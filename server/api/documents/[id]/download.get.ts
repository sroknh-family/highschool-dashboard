/**
 * GET /api/documents/:id/download
 * Checks the user is approved (admin or student) and issues a 60-second
 * signed download URL from the private `documents` Supabase Storage bucket.
 */
export default defineEventHandler(async (event) => {
  await requireUser(event)
  const id = parseUuidParam(event, 'id')

  const supabase = createSupabaseAdmin(event)
  const { data: doc, error: lookupError } = await supabase
    .from('documents')
    .select('id, title, storage_path')
    .eq('id', id)
    .maybeSingle()

  if (lookupError)
    throw createError({ statusCode: 500, message: lookupError.message })
  if (!doc)
    throw createError({ statusCode: 404, message: 'Document not found' })

  const { data: signed, error: signError } = await supabase.storage
    .from('documents')
    .createSignedUrl(doc.storage_path, 60, {
      download: doc.title,
    })

  if (signError || !signed?.signedUrl) {
    throw createError({ statusCode: 500, message: signError?.message || 'Could not generate download link' })
  }

  return {
    url: signed.signedUrl,
    expiresIn: 60,
    title: doc.title,
  }
})
