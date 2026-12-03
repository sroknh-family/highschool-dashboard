/**
 * POST /api/documents
 * Uploads a document to the private Supabase Storage `documents` bucket
 * and records metadata in `public.documents`. Admin only.
 * Enforces allowed file types (PDF, images, Office, text/CSV) and 20 MB limit.
 */
import { readMultipartFormData } from 'h3'

const MAX_FILE_BYTES = 20 * 1024 * 1024 // 20 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

const EXTENSION_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })

  const parts = await readMultipartFormData(event)
  if (!parts || parts.length === 0) {
    throw createError({ statusCode: 400, message: 'Missing multipart form data' })
  }

  const filePart = parts.find(p => p.name === 'file' && p.data)
  if (!filePart || !filePart.filename) {
    throw createError({ statusCode: 400, message: 'File is required' })
  }

  const titlePart = parts.find(p => p.name === 'title')
  const descPart = parts.find(p => p.name === 'description')

  const rawTitle = titlePart ? new TextDecoder().decode(titlePart.data).trim() : ''
  const rawDescription = descPart ? new TextDecoder().decode(descPart.data).trim() : ''
  const title = (rawTitle || filePart.filename).slice(0, 200)
  const description = rawDescription ? rawDescription.slice(0, 1000) : null

  const sizeBytes = filePart.data.byteLength
  if (sizeBytes === 0) {
    throw createError({ statusCode: 400, message: 'Uploaded file is empty' })
  }
  if (sizeBytes > MAX_FILE_BYTES) {
    throw createError({ statusCode: 413, message: 'File exceeds the 20 MB limit' })
  }

  const ext = filePart.filename.split('.').pop()?.toLowerCase() || ''
  const reportedMime = (filePart.type || '').toLowerCase()
  const resolvedMime = ALLOWED_MIME_TYPES.has(reportedMime)
    ? reportedMime
    : EXTENSION_TO_MIME[ext]

  if (!resolvedMime) {
    throw createError({
      statusCode: 400,
      message: 'Unsupported file type. Allowed: PDF, images, Word, Excel, PowerPoint, TXT, CSV.',
    })
  }

  const safeFilename = filePart.filename.replace(/[^\w.-]/g, '_').slice(0, 120)
  const storagePath = `${crypto.randomUUID()}-${safeFilename}`

  const supabase = createSupabaseAdmin(event)

  const { error: uploadError } = await supabase.storage
    .from('documents')
    .upload(storagePath, new Uint8Array(filePart.data), {
      contentType: resolvedMime,
      upsert: false,
    })

  if (uploadError) {
    throw createError({ statusCode: 500, message: `Storage upload failed: ${uploadError.message}` })
  }

  const { data: row, error: dbError } = await supabase
    .from('documents')
    .insert({
      title,
      description,
      storage_path: storagePath,
      mime_type: resolvedMime,
      size_bytes: sizeBytes,
      uploaded_by: user.userId,
    })
    .select('id, title, description, mime_type, size_bytes, created_at')
    .single()

  if (dbError) {
    // Clean up orphaned storage object if DB insert fails
    await supabase.storage.from('documents').remove([storagePath]).catch(() => {})
    throw createError({ statusCode: 500, message: dbError.message })
  }

  return row
})
