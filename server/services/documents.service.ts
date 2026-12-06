import type { UpdateDocumentInput } from '#shared/schemas/documents'
import type { ClassSummaryDTO, DocumentCategory, DocumentDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  DOCUMENT_EXTENSION_TO_MIME,
  MAX_DOCUMENT_BYTES,
} from '#shared/constants/content'
import { createError } from 'h3'
import { resolveDownloadFilename } from '../utils/documentFilename'
import { listClassSummariesMap } from './classes.service'

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

function normalizeDocRow(
  row: {
    id: string
    title: string
    description: string | null
    category?: string | null
    class_id?: string | null
    mime_type: string | null
    size_bytes: number | null
    created_at: string
  },
  classMap?: Map<string, ClassSummaryDTO>,
): DocumentDTO {
  const classId = row.class_id ?? null
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: (row.category || 'general') as DocumentCategory,
    class_id: classId,
    classInfo: classId && classMap ? (classMap.get(classId) ?? null) : null,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    created_at: row.created_at,
  }
}

export async function listDocuments(
  supabase: SupabaseClient,
  opts: { q?: string, category?: string, classId?: string, allowedClassIds?: string[] | null } = {},
): Promise<DocumentDTO[]> {
  const [primaryRes, classMap] = await Promise.all([
    supabase
      .from('documents')
      .select('id, title, description, category, class_id, mime_type, size_bytes, created_at')
      .order('created_at', { ascending: false }),
    listClassSummariesMap(supabase),
  ])

  let rawRows: Array<{
    id: string
    title: string
    description: string | null
    category?: string | null
    class_id?: string | null
    mime_type: string | null
    size_bytes: number | null
    created_at: string
  }>

  if (isMissingColumnError(primaryRes.error)) {
    const withCatRes = await supabase
      .from('documents')
      .select('id, title, description, category, mime_type, size_bytes, created_at')
      .order('created_at', { ascending: false })

    if (!withCatRes.error) {
      rawRows = withCatRes.data ?? []
    }
    else if (isMissingColumnError(withCatRes.error)) {
      const fallbackRes = await supabase
        .from('documents')
        .select('id, title, description, mime_type, size_bytes, created_at')
        .order('created_at', { ascending: false })

      if (fallbackRes.error) {
        throw createError({ statusCode: 500, message: fallbackRes.error.message })
      }
      rawRows = fallbackRes.data ?? []
    }
    else {
      throw createError({ statusCode: 500, message: withCatRes.error.message })
    }
  }
  else {
    if (primaryRes.error) {
      throw createError({ statusCode: 500, message: primaryRes.error.message })
    }
    rawRows = primaryRes.data ?? []
  }

  let items = rawRows.map(row => normalizeDocRow(row, classMap))

  if (opts.allowedClassIds !== undefined && opts.allowedClassIds !== null) {
    const allowed = new Set(opts.allowedClassIds)
    items = items.filter(d => d.class_id === null || allowed.has(d.class_id))
  }

  const category = String(opts.category || '').trim()
  if (category && category !== 'all') {
    items = items.filter(d => d.category === category)
  }

  const classId = String(opts.classId || '').trim()
  if (classId === 'unassigned') {
    items = items.filter(d => !d.class_id)
  }
  else if (classId && classId !== 'all') {
    items = items.filter(d => d.class_id === classId)
  }

  const q = String(opts.q || '').trim().toLowerCase()
  if (q) {
    items = items.filter(d =>
      d.title.toLowerCase().includes(q)
      || (d.description || '').toLowerCase().includes(q)
      || (d.classInfo?.subject || '').toLowerCase().includes(q)
      || (d.classInfo?.teacher_name || '').toLowerCase().includes(q),
    )
  }

  return items
}

export async function uploadDocument(
  supabase: SupabaseClient,
  params: {
    filename: string
    reportedMime: string
    data: Uint8Array
    title: string
    description: string | null
    category: DocumentCategory
    classId?: string | null
    uploadedBy: string
  },
): Promise<DocumentDTO> {
  const sizeBytes = params.data.byteLength
  if (sizeBytes === 0) {
    throw createError({ statusCode: 400, message: 'Uploaded file is empty' })
  }
  if (sizeBytes > MAX_DOCUMENT_BYTES) {
    throw createError({ statusCode: 413, message: 'File exceeds the 20 MB limit' })
  }

  const ext = params.filename.split('.').pop()?.toLowerCase() || ''
  const reportedMime = params.reportedMime.toLowerCase()
  const resolvedMime = ALLOWED_DOCUMENT_MIME_TYPES.has(reportedMime)
    ? reportedMime
    : DOCUMENT_EXTENSION_TO_MIME[ext]

  if (!resolvedMime) {
    throw createError({
      statusCode: 400,
      message: 'Unsupported file type. Allowed: PDF, images, Word, Excel, PowerPoint, TXT, CSV.',
    })
  }

  const safeFilename = params.filename.replace(/[^\w.-]/g, '_').slice(0, 120)
  const storagePath = `${crypto.randomUUID()}-${safeFilename}`

  const { error: uploadError } = await supabase.storage
    .from('documents')
    .upload(storagePath, params.data, {
      contentType: resolvedMime,
      upsert: false,
    })

  if (uploadError) {
    throw createError({ statusCode: 500, message: `Storage upload failed: ${uploadError.message}` })
  }

  const primaryRes = await supabase
    .from('documents')
    .insert({
      title: params.title,
      description: params.description,
      category: params.category,
      class_id: params.classId ?? null,
      storage_path: storagePath,
      mime_type: resolvedMime,
      size_bytes: sizeBytes,
      uploaded_by: params.uploadedBy,
    })
    .select('id, title, description, category, class_id, mime_type, size_bytes, created_at')
    .single()

  if (isMissingColumnError(primaryRes.error)) {
    const withCatRes = await supabase
      .from('documents')
      .insert({
        title: params.title,
        description: params.description,
        category: params.category,
        storage_path: storagePath,
        mime_type: resolvedMime,
        size_bytes: sizeBytes,
        uploaded_by: params.uploadedBy,
      })
      .select('id, title, description, category, mime_type, size_bytes, created_at')
      .single()

    if (!withCatRes.error && withCatRes.data) {
      return normalizeDocRow(withCatRes.data)
    }

    const fallbackRes = await supabase
      .from('documents')
      .insert({
        title: params.title,
        description: params.description,
        storage_path: storagePath,
        mime_type: resolvedMime,
        size_bytes: sizeBytes,
        uploaded_by: params.uploadedBy,
      })
      .select('id, title, description, mime_type, size_bytes, created_at')
      .single()

    if (fallbackRes.error || !fallbackRes.data) {
      await supabase.storage.from('documents').remove([storagePath]).catch(() => {})
      throw createError({ statusCode: 500, message: fallbackRes.error?.message || 'Failed to save document metadata' })
    }
    return normalizeDocRow(fallbackRes.data)
  }

  if (primaryRes.error || !primaryRes.data) {
    await supabase.storage.from('documents').remove([storagePath]).catch(() => {})
    throw createError({ statusCode: 500, message: primaryRes.error?.message || 'Failed to save document metadata' })
  }

  const classMap = primaryRes.data.class_id ? await listClassSummariesMap(supabase) : undefined
  return normalizeDocRow(primaryRes.data, classMap)
}

export async function updateDocument(
  supabase: SupabaseClient,
  id: string,
  input: UpdateDocumentInput,
): Promise<DocumentDTO> {
  const updateFields: Record<string, unknown> = {}
  if (input.title !== undefined)
    updateFields.title = input.title
  if (input.description !== undefined)
    updateFields.description = input.description || null
  if (input.category !== undefined)
    updateFields.category = input.category
  if (input.class_id !== undefined)
    updateFields.class_id = input.class_id

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const primaryRes = await supabase
    .from('documents')
    .update(updateFields)
    .eq('id', id)
    .select('id, title, description, category, class_id, mime_type, size_bytes, created_at')
    .maybeSingle()

  if (isMissingColumnError(primaryRes.error)) {
    const fallbackFields: Record<string, unknown> = {}
    if (input.title !== undefined)
      fallbackFields.title = input.title
    if (input.description !== undefined)
      fallbackFields.description = input.description || null

    if (Object.keys(fallbackFields).length === 0) {
      const existing = await supabase
        .from('documents')
        .select('id, title, description, mime_type, size_bytes, created_at')
        .eq('id', id)
        .maybeSingle()
      if (existing.error)
        throw createError({ statusCode: 500, message: existing.error.message })
      if (!existing.data)
        throw createError({ statusCode: 404, message: 'Document not found' })
      return normalizeDocRow(existing.data)
    }

    const fallbackRes = await supabase
      .from('documents')
      .update(fallbackFields)
      .eq('id', id)
      .select('id, title, description, mime_type, size_bytes, created_at')
      .maybeSingle()

    if (fallbackRes.error)
      throw createError({ statusCode: 500, message: fallbackRes.error.message })
    if (!fallbackRes.data)
      throw createError({ statusCode: 404, message: 'Document not found' })

    return normalizeDocRow(fallbackRes.data)
  }

  if (primaryRes.error)
    throw createError({ statusCode: 500, message: primaryRes.error.message })
  if (!primaryRes.data)
    throw createError({ statusCode: 404, message: 'Document not found' })

  const classMap = primaryRes.data.class_id ? await listClassSummariesMap(supabase) : undefined
  return normalizeDocRow(primaryRes.data, classMap)
}

export async function deleteDocument(supabase: SupabaseClient, id: string) {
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
}

export async function createDocumentDownloadUrl(
  supabase: SupabaseClient,
  id: string,
  opts: { inline?: boolean, allowedClassIds?: string[] | null } = {},
) {
  const primary = await supabase
    .from('documents')
    .select('id, title, storage_path, mime_type, class_id')
    .eq('id', id)
    .maybeSingle()

  let doc: { id: string, title: string, storage_path: string, mime_type: string | null, class_id?: string | null } | null
  if (isMissingColumnError(primary.error)) {
    const fallback = await supabase
      .from('documents')
      .select('id, title, storage_path, mime_type')
      .eq('id', id)
      .maybeSingle()

    if (fallback.error)
      throw createError({ statusCode: 500, message: fallback.error.message })
    doc = fallback.data
  }
  else {
    if (primary.error)
      throw createError({ statusCode: 500, message: primary.error.message })
    doc = primary.data
  }

  if (!doc)
    throw createError({ statusCode: 404, message: 'Document not found' })

  if (opts.allowedClassIds !== undefined && opts.allowedClassIds !== null && doc.class_id) {
    if (!opts.allowedClassIds.includes(doc.class_id)) {
      throw createError({ statusCode: 403, message: 'This document belongs to another class.' })
    }
  }

  const filename = resolveDownloadFilename(doc.title, doc.storage_path, doc.mime_type)
  const { data: signed, error: signError } = await supabase.storage
    .from('documents')
    .createSignedUrl(
      doc.storage_path,
      60,
      opts.inline ? undefined : { download: filename },
    )

  if (signError || !signed?.signedUrl) {
    throw createError({ statusCode: 500, message: signError?.message || 'Could not generate download link' })
  }

  return {
    url: signed.signedUrl,
    expiresIn: 60,
    title: doc.title,
    filename,
  }
}
