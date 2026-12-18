import type { UpdateDocumentInput } from '#shared/schemas/documents'
import type { ClassSummaryDTO, DocumentCategory, DocumentDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  MAX_DOCUMENT_BYTES,
  normalizeAcademicYear,
} from '#shared/constants/content'
import { createError } from 'h3'
import { resolveDownloadFilename } from '../utils/documentFilename'
import { resolveSafeDocumentUpload } from '../utils/uploadSafety'
import { listClassSummariesMap } from './classes.service'
import { computeEffectiveFolderScopes, isMissingFoldersSchemaError } from './documentFolders.service'

async function fetchFolderScopesSafe(
  supabase: SupabaseClient,
  classMap?: Map<string, ClassSummaryDTO>,
) {
  try {
    const { data, error } = await supabase
      .from('document_folders')
      .select('id, parent_id, is_public, class_id, grade')

    if (error) {
      if (isMissingFoldersSchemaError(error))
        return new Map()
      throw createError({ statusCode: 500, message: error.message || 'Failed to verify document folder permissions' })
    }

    if (!data)
      return new Map()

    return computeEffectiveFolderScopes(
      data as Array<{ id: string, parent_id: string | null, is_public: boolean, class_id: string | null, grade: string | null }>,
      classMap,
    )
  }
  catch (err: any) {
    if (err?.statusCode)
      throw err
    if (isMissingFoldersSchemaError(err))
      return new Map()
    throw createError({ statusCode: 500, message: err?.message || 'Failed to verify document folder permissions' })
  }
}

interface RawDocRow {
  id: string
  title: string
  description: string | null
  category?: string | null
  class_id?: string | null
  grade?: string | null
  academic_year?: string | null
  folder_id?: string | null
  is_public?: boolean | null
  mime_type: string | null
  size_bytes: number | null
  created_at: string
}

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

export function canStudentAccessDocument(
  doc: { class_id: string | null, grade: string | null, is_public?: boolean },
  allowedClassIds: Set<string>,
  allowedGrades: Set<string>,
): boolean {
  if (doc.is_public)
    return true
  if (doc.class_id !== null)
    return allowedClassIds.has(doc.class_id)
  if (doc.grade !== null)
    return allowedGrades.has(doc.grade)
  return true
}

function normalizeDocRow(
  row: RawDocRow,
  classMap?: Map<string, ClassSummaryDTO>,
  stripPrivateClass = false,
): DocumentDTO {
  const classId = stripPrivateClass ? null : (row.class_id ?? null)
  const classInfo = classId && classMap ? (classMap.get(classId) ?? null) : null
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: (row.category || 'general') as DocumentCategory,
    class_id: classId,
    classInfo,
    grade: row.grade ?? classInfo?.grade ?? null,
    academic_year: row.academic_year ?? null,
    folder_id: row.folder_id ?? null,
    is_public: Boolean(row.is_public),
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    created_at: row.created_at,
  }
}

export async function listDocuments(
  supabase: SupabaseClient,
  opts: {
    q?: string
    category?: string
    classId?: string
    grade?: string
    academicYear?: string
    folderId?: string
    visibility?: 'all' | 'public' | 'private'
    publicOnly?: boolean
    allowedClassIds?: string[] | null
    allowedGrades?: string[] | null
  } = {},
): Promise<DocumentDTO[]> {
  const [primaryRes, classMap] = await Promise.all([
    supabase
      .from('documents')
      .select('id, title, description, category, class_id, grade, academic_year, folder_id, is_public, mime_type, size_bytes, created_at')
      .order('created_at', { ascending: false }),
    opts.publicOnly
      ? Promise.resolve(new Map<string, ClassSummaryDTO>())
      : listClassSummariesMap(supabase),
  ])

  let rawRows: RawDocRow[]

  if (isMissingColumnError(primaryRes.error)) {
    const selects = [
      'id, title, description, category, class_id, grade, academic_year, mime_type, size_bytes, created_at',
      'id, title, description, category, class_id, mime_type, size_bytes, created_at',
      'id, title, description, category, mime_type, size_bytes, created_at',
      'id, title, description, mime_type, size_bytes, created_at',
    ]
    let resolved: RawDocRow[] | null = null
    let lastError = primaryRes.error
    for (const cols of selects) {
      const res = await supabase
        .from('documents')
        .select(cols)
        .order('created_at', { ascending: false })
      if (!res.error) {
        resolved = (res.data ?? []) as unknown as RawDocRow[]
        break
      }
      lastError = res.error
      if (!isMissingColumnError(res.error)) {
        throw createError({ statusCode: 500, message: res.error.message })
      }
    }
    if (!resolved) {
      throw createError({ statusCode: 500, message: lastError?.message || 'Failed to load documents' })
    }
    rawRows = resolved
  }
  else {
    if (primaryRes.error) {
      throw createError({ statusCode: 500, message: primaryRes.error.message })
    }
    rawRows = primaryRes.data ?? []
  }

  let items = rawRows.map(row => normalizeDocRow(row, classMap, Boolean(opts.publicOnly)))

  if (opts.publicOnly) {
    items = items.filter(d => d.is_public)
  }
  else if (opts.allowedClassIds !== undefined && opts.allowedClassIds !== null) {
    const allowedClassSet = new Set(opts.allowedClassIds)
    const allowedGradeSet = new Set(
      opts.allowedGrades !== undefined && opts.allowedGrades !== null
        ? opts.allowedGrades
        : opts.allowedClassIds
            .map(id => classMap.get(id)?.grade)
            .filter((g): g is string => Boolean(g)),
    )
    const needsFolderScope = items.some(d => !d.is_public && d.folder_id && !d.class_id)
    const folderScopes = needsFolderScope ? await fetchFolderScopesSafe(supabase, classMap) : new Map()
    items = items.filter((d) => {
      if (d.is_public || d.class_id !== null || !d.folder_id) {
        return canStudentAccessDocument(d, allowedClassSet, allowedGradeSet)
      }
      const folderScope = folderScopes.get(d.folder_id)
      return canStudentAccessDocument({
        class_id: d.class_id ?? folderScope?.class_id ?? null,
        grade: d.grade ?? folderScope?.grade ?? null,
        is_public: false,
      }, allowedClassSet, allowedGradeSet)
    })
  }

  if (opts.visibility === 'public') {
    items = items.filter(d => d.is_public)
  }
  else if (opts.visibility === 'private') {
    items = items.filter(d => !d.is_public)
  }

  const folderId = String(opts.folderId || '').trim()
  if (folderId === 'root') {
    items = items.filter(d => !d.folder_id)
  }
  else if (folderId && folderId !== 'all') {
    items = items.filter(d => d.folder_id === folderId)
  }

  const grade = String(opts.grade || '').trim()
  if (grade === 'general') {
    items = items.filter(d => !d.grade && !d.class_id)
  }
  else if (grade && grade !== 'all') {
    items = items.filter(d => d.grade === grade)
  }

  const academicYear = normalizeAcademicYear(opts.academicYear)
  if (academicYear && academicYear !== 'all') {
    items = items.filter(d => d.academic_year === academicYear)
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
      || (d.grade || '').toLowerCase().includes(q)
      || (d.academic_year || '').toLowerCase().includes(q)
      || (d.classInfo?.subject || '').toLowerCase().includes(q)
      || (d.classInfo?.group_name || '').toLowerCase().includes(q)
      || (d.classInfo?.teacher_name || '').toLowerCase().includes(q),
    )
  }

  items.sort((a, b) => {
    const yearA = a.academic_year || ''
    const yearB = b.academic_year || ''
    if (yearA !== yearB) {
      if (!yearA)
        return 1
      if (!yearB)
        return -1
      return yearB.localeCompare(yearA)
    }
    return b.created_at.localeCompare(a.created_at)
  })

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
    grade?: string | null
    academicYear?: string | null
    folderId?: string | null
    isPublic?: boolean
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

  const { mimeType: resolvedMime, safeFilename } = resolveSafeDocumentUpload(
    params.filename,
    params.reportedMime,
    params.data,
  )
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

  const normalizedYear = params.academicYear ? normalizeAcademicYear(params.academicYear) : null
  const cleanupStorage = async () => {
    await supabase.storage.from('documents').remove([storagePath]).catch(() => {})
  }

  const attempts: Array<{
    payload: Record<string, unknown>
    select: string
  }> = [
    {
      payload: {
        title: params.title,
        description: params.description,
        category: params.category,
        class_id: params.classId ?? null,
        grade: params.grade ?? null,
        academic_year: normalizedYear,
        folder_id: params.folderId ?? null,
        is_public: Boolean(params.isPublic),
        storage_path: storagePath,
        mime_type: resolvedMime,
        size_bytes: sizeBytes,
        uploaded_by: params.uploadedBy,
      },
      select: 'id, title, description, category, class_id, grade, academic_year, folder_id, is_public, mime_type, size_bytes, created_at',
    },
    {
      payload: {
        title: params.title,
        description: params.description,
        category: params.category,
        class_id: params.classId ?? null,
        grade: params.grade ?? null,
        academic_year: normalizedYear,
        storage_path: storagePath,
        mime_type: resolvedMime,
        size_bytes: sizeBytes,
        uploaded_by: params.uploadedBy,
      },
      select: 'id, title, description, category, class_id, grade, academic_year, mime_type, size_bytes, created_at',
    },
    {
      payload: {
        title: params.title,
        description: params.description,
        category: params.category,
        class_id: params.classId ?? null,
        storage_path: storagePath,
        mime_type: resolvedMime,
        size_bytes: sizeBytes,
        uploaded_by: params.uploadedBy,
      },
      select: 'id, title, description, category, class_id, mime_type, size_bytes, created_at',
    },
    {
      payload: {
        title: params.title,
        description: params.description,
        category: params.category,
        storage_path: storagePath,
        mime_type: resolvedMime,
        size_bytes: sizeBytes,
        uploaded_by: params.uploadedBy,
      },
      select: 'id, title, description, category, mime_type, size_bytes, created_at',
    },
    {
      payload: {
        title: params.title,
        description: params.description,
        storage_path: storagePath,
        mime_type: resolvedMime,
        size_bytes: sizeBytes,
        uploaded_by: params.uploadedBy,
      },
      select: 'id, title, description, mime_type, size_bytes, created_at',
    },
  ]

  let lastError: { code?: string, message?: string } | null = null
  for (const attempt of attempts) {
    const res = await supabase
      .from('documents')
      .insert(attempt.payload)
      .select(attempt.select)
      .single()

    if (!res.error && res.data) {
      const row = res.data as unknown as RawDocRow
      const classMap = row.class_id ? await listClassSummariesMap(supabase) : undefined
      return normalizeDocRow(row, classMap)
    }

    lastError = res.error
    if (!isMissingColumnError(res.error)) {
      await cleanupStorage()
      throw createError({ statusCode: 500, message: res.error?.message || 'Failed to save document metadata' })
    }
  }

  await cleanupStorage()
  throw createError({ statusCode: 500, message: lastError?.message || 'Failed to save document metadata' })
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
  if (input.grade !== undefined)
    updateFields.grade = input.grade || null
  if (input.academic_year !== undefined)
    updateFields.academic_year = input.academic_year ? normalizeAcademicYear(input.academic_year) : null
  if (input.folder_id !== undefined)
    updateFields.folder_id = input.folder_id
  if (input.is_public !== undefined)
    updateFields.is_public = input.is_public

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const primaryRes = await supabase
    .from('documents')
    .update(updateFields)
    .eq('id', id)
    .select('id, title, description, category, class_id, grade, academic_year, folder_id, is_public, mime_type, size_bytes, created_at')
    .maybeSingle()

  if (isMissingColumnError(primaryRes.error)) {
    const without0011 = { ...updateFields }
    delete without0011.folder_id
    delete without0011.is_public

    if (Object.keys(without0011).length > 0) {
      const with0010 = await supabase
        .from('documents')
        .update(without0011)
        .eq('id', id)
        .select('id, title, description, category, class_id, grade, academic_year, mime_type, size_bytes, created_at')
        .maybeSingle()

      if (!with0010.error) {
        if (!with0010.data)
          throw createError({ statusCode: 404, message: 'Document not found' })
        const classMap = with0010.data.class_id ? await listClassSummariesMap(supabase) : undefined
        return normalizeDocRow(with0010.data, classMap)
      }
      if (!isMissingColumnError(with0010.error)) {
        throw createError({ statusCode: 500, message: with0010.error.message })
      }
    }

    const withoutGradeYearFields = { ...without0011 }
    delete withoutGradeYearFields.grade
    delete withoutGradeYearFields.academic_year

    if (Object.keys(withoutGradeYearFields).length > 0) {
      const withClassRes = await supabase
        .from('documents')
        .update(withoutGradeYearFields)
        .eq('id', id)
        .select('id, title, description, category, class_id, mime_type, size_bytes, created_at')
        .maybeSingle()

      if (!withClassRes.error) {
        if (!withClassRes.data)
          throw createError({ statusCode: 404, message: 'Document not found' })
        const classMap = withClassRes.data.class_id ? await listClassSummariesMap(supabase) : undefined
        return normalizeDocRow(withClassRes.data, classMap)
      }
      if (!isMissingColumnError(withClassRes.error)) {
        throw createError({ statusCode: 500, message: withClassRes.error.message })
      }
    }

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

  // Delete metadata first so a DB failure never leaves an intact row pointing at a deleted Storage blob
  const { error: dbError } = await supabase
    .from('documents')
    .delete()
    .eq('id', id)

  if (dbError) {
    throw createError({ statusCode: 500, message: dbError.message })
  }

  if (doc.storage_path) {
    await supabase.storage
      .from('documents')
      .remove([doc.storage_path])
      .catch(() => {})
  }

  return { ok: true }
}

export async function createDocumentDownloadUrl(
  supabase: SupabaseClient,
  id: string,
  opts: {
    inline?: boolean
    publicOnly?: boolean
    allowedClassIds?: string[] | null
    allowedGrades?: string[] | null
  } = {},
) {
  const primary = await supabase
    .from('documents')
    .select('id, title, storage_path, mime_type, class_id, grade, folder_id, is_public')
    .eq('id', id)
    .maybeSingle()

  let doc: {
    id: string
    title: string
    storage_path: string
    mime_type: string | null
    class_id?: string | null
    grade?: string | null
    folder_id?: string | null
    is_public?: boolean | null
  } | null

  if (isMissingColumnError(primary.error)) {
    const selects = [
      'id, title, storage_path, mime_type, class_id, grade',
      'id, title, storage_path, mime_type, class_id',
      'id, title, storage_path, mime_type',
    ]
    let resolved: typeof doc = null
    let lastErr = primary.error
    for (const cols of selects) {
      const res = await supabase
        .from('documents')
        .select(cols)
        .eq('id', id)
        .maybeSingle()
      if (!res.error) {
        resolved = res.data as typeof doc
        lastErr = null
        break
      }
      lastErr = res.error
      if (!isMissingColumnError(res.error)) {
        throw createError({ statusCode: 500, message: res.error.message })
      }
    }
    if (lastErr)
      throw createError({ statusCode: 500, message: lastErr.message })
    doc = resolved
  }
  else {
    if (primary.error)
      throw createError({ statusCode: 500, message: primary.error.message })
    doc = primary.data
  }

  if (!doc)
    throw createError({ statusCode: 404, message: 'Document not found' })

  if (opts.publicOnly) {
    if (!doc.is_public) {
      throw createError({ statusCode: 404, message: 'Document not found' })
    }
  }
  else if (opts.allowedClassIds !== undefined && opts.allowedClassIds !== null) {
    const allowedClassSet = new Set(opts.allowedClassIds)
    let classMap: Map<string, ClassSummaryDTO> | undefined
    let allowedGradesList = opts.allowedGrades
    if (allowedGradesList === undefined || allowedGradesList === null) {
      classMap = await listClassSummariesMap(supabase)
      allowedGradesList = opts.allowedClassIds
        .map(cid => classMap!.get(cid)?.grade)
        .filter((g): g is string => Boolean(g))
    }
    const allowedGradeSet = new Set(allowedGradesList)

    let effectiveClassId = doc.class_id ?? null
    let effectiveGrade = doc.grade ?? null
    if (!doc.is_public && !effectiveClassId && doc.folder_id) {
      classMap ??= await listClassSummariesMap(supabase)
      const folderScopes = await fetchFolderScopesSafe(supabase, classMap)
      const folderScope = folderScopes.get(doc.folder_id)
      effectiveClassId = folderScope?.class_id ?? null
      effectiveGrade = effectiveGrade ?? folderScope?.grade ?? null
    }
    if (!effectiveGrade && effectiveClassId) {
      classMap ??= await listClassSummariesMap(supabase)
      effectiveGrade = classMap.get(effectiveClassId)?.grade ?? null
    }

    if (!canStudentAccessDocument({
      class_id: effectiveClassId,
      grade: effectiveGrade,
      is_public: Boolean(doc.is_public),
    }, allowedClassSet, allowedGradeSet)) {
      throw createError({ statusCode: 403, message: 'This document belongs to another grade or class.' })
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
