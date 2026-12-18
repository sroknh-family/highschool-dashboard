import type { CreateDocumentFolderInput, UpdateDocumentFolderInput } from '#shared/schemas/documents'
import type { ClassSummaryDTO, DocumentFolderDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeAcademicYear } from '#shared/constants/content'
import { createError } from 'h3'
import { listClassSummariesMap } from './classes.service'

interface RawFolderRow {
  id: string
  name: string
  parent_id: string | null
  grade: string | null
  academic_year: string | null
  class_id: string | null
  is_public: boolean
  created_at: string
  updated_at: string
}

const FOLDER_MIGRATION_HINT = 'Document folders require running supabase/migrations/0011_document_folders_and_public.sql in Supabase SQL Editor first.'

export function isMissingFoldersSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

export function canStudentAccessFolder(
  folder: { is_public: boolean, class_id: string | null, grade: string | null },
  allowedClassIds: Set<string>,
  allowedGrades: Set<string>,
): boolean {
  if (folder.is_public)
    return true
  if (folder.class_id !== null)
    return allowedClassIds.has(folder.class_id)
  if (folder.grade !== null)
    return allowedGrades.has(folder.grade)
  return true
}

export interface EffectiveFolderScope {
  is_public: boolean
  class_id: string | null
  grade: string | null
}

/**
 * Resolve effective `{ is_public, class_id, grade }` for every folder by walking
 * up `parent_id` chains so a private child folder inherits its ancestor's
 * class/grade restriction when its own metadata is blank.
 */
export function computeEffectiveFolderScopes(
  rows: ReadonlyArray<{
    id: string
    parent_id?: string | null
    is_public?: boolean | null
    class_id?: string | null
    grade?: string | null
  }>,
  classMap?: Map<string, ClassSummaryDTO>,
): Map<string, EffectiveFolderScope> {
  const byId = new Map<string, (typeof rows)[number]>()
  for (const row of rows) {
    byId.set(row.id, row)
  }

  const scopes = new Map<string, EffectiveFolderScope>()
  for (const row of rows) {
    if (row.is_public) {
      scopes.set(row.id, {
        is_public: true,
        class_id: null,
        grade: row.grade ?? null,
      })
      continue
    }

    let effectiveClassId: string | null = row.class_id ?? null
    let effectiveGrade: string | null = row.grade ?? null
    const visited = new Set<string>([row.id])
    let parentId = row.parent_id ?? null

    while (parentId && !visited.has(parentId)) {
      visited.add(parentId)
      const parent = byId.get(parentId)
      if (!parent)
        break
      if (!effectiveClassId && parent.class_id)
        effectiveClassId = parent.class_id
      if (!effectiveGrade && parent.grade)
        effectiveGrade = parent.grade
      parentId = parent.parent_id ?? null
    }

    if (!effectiveGrade && effectiveClassId && classMap) {
      effectiveGrade = classMap.get(effectiveClassId)?.grade ?? null
    }

    scopes.set(row.id, {
      is_public: false,
      class_id: effectiveClassId,
      grade: effectiveGrade,
    })
  }
  return scopes
}

function normalizeFolderRow(
  row: RawFolderRow,
  opts: {
    classMap?: Map<string, ClassSummaryDTO>
    documentCount?: number
    subfolderCount?: number
    stripPrivateClass?: boolean
  } = {},
): DocumentFolderDTO {
  const classId = opts.stripPrivateClass ? null : (row.class_id ?? null)
  const classInfo = classId && opts.classMap ? (opts.classMap.get(classId) ?? null) : null
  return {
    id: row.id,
    name: row.name,
    parent_id: row.parent_id ?? null,
    grade: row.grade ?? classInfo?.grade ?? null,
    academic_year: row.academic_year ?? null,
    class_id: classId,
    classInfo,
    is_public: Boolean(row.is_public),
    documentCount: opts.documentCount ?? 0,
    subfolderCount: opts.subfolderCount ?? 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function listDocumentFolders(
  supabase: SupabaseClient,
  opts: {
    publicOnly?: boolean
    allowedClassIds?: string[] | null
    allowedGrades?: string[] | null
  } = {},
): Promise<DocumentFolderDTO[]> {
  const [foldersRes, docsRes, classMap] = await Promise.all([
    supabase
      .from('document_folders')
      .select('id, name, parent_id, grade, academic_year, class_id, is_public, created_at, updated_at')
      .order('name', { ascending: true }),
    supabase
      .from('documents')
      .select('id, folder_id, is_public, class_id, grade'),
    opts.publicOnly
      ? Promise.resolve(new Map<string, ClassSummaryDTO>())
      : listClassSummariesMap(supabase),
  ])

  if (isMissingFoldersSchemaError(foldersRes.error))
    return []
  if (foldersRes.error)
    throw createError({ statusCode: 500, message: foldersRes.error.message })

  const rawFolders = (foldersRes.data ?? []) as RawFolderRow[]
  const folderScopes = computeEffectiveFolderScopes(rawFolders, classMap)
  const allowedClassSet = opts.allowedClassIds !== undefined && opts.allowedClassIds !== null
    ? new Set(opts.allowedClassIds)
    : null
  const allowedGradeSet = allowedClassSet
    ? new Set(
        opts.allowedGrades !== undefined && opts.allowedGrades !== null
          ? opts.allowedGrades
          : [...allowedClassSet].map(id => classMap.get(id)?.grade).filter((g): g is string => Boolean(g)),
      )
    : null

  const visibleFolders = rawFolders.filter((row) => {
    if (opts.publicOnly)
      return Boolean(row.is_public)
    if (allowedClassSet && allowedGradeSet) {
      const scope = folderScopes.get(row.id)
      return canStudentAccessFolder(
        {
          is_public: Boolean(row.is_public),
          class_id: scope?.class_id ?? row.class_id ?? null,
          grade: scope?.grade ?? row.grade ?? null,
        },
        allowedClassSet,
        allowedGradeSet,
      )
    }
    return true
  })

  const docCounts = new Map<string, number>()
  if (!docsRes.error) {
    for (const doc of docsRes.data ?? []) {
      const typed = doc as {
        folder_id?: string | null
        is_public?: boolean | null
        class_id?: string | null
        grade?: string | null
      }
      if (!typed.folder_id)
        continue
      if (opts.publicOnly && !typed.is_public)
        continue
      if (!opts.publicOnly && allowedClassSet && allowedGradeSet) {
        const folderScope = folderScopes.get(typed.folder_id)
        const docClassId = typed.class_id ?? folderScope?.class_id ?? null
        const docGrade = typed.grade
          ?? (typed.class_id ? (classMap.get(typed.class_id)?.grade ?? null) : null)
          ?? (folderScope?.grade ?? null)
        const accessible = Boolean(typed.is_public)
          || (docClassId
            ? allowedClassSet.has(docClassId)
            : docGrade
              ? allowedGradeSet.has(docGrade)
              : true)
        if (!accessible)
          continue
      }
      docCounts.set(typed.folder_id, (docCounts.get(typed.folder_id) ?? 0) + 1)
    }
  }
  else if (!isMissingFoldersSchemaError(docsRes.error)) {
    throw createError({ statusCode: 500, message: docsRes.error.message })
  }

  const subfolderCounts = new Map<string, number>()
  for (const row of visibleFolders) {
    if (row.parent_id) {
      subfolderCounts.set(row.parent_id, (subfolderCounts.get(row.parent_id) ?? 0) + 1)
    }
  }

  const result = visibleFolders.map(row =>
    normalizeFolderRow(row, {
      classMap,
      documentCount: docCounts.get(row.id) ?? 0,
      subfolderCount: subfolderCounts.get(row.id) ?? 0,
      stripPrivateClass: Boolean(opts.publicOnly),
    }),
  )

  result.sort((a, b) => {
    const yearA = a.academic_year || ''
    const yearB = b.academic_year || ''
    if (yearA !== yearB) {
      if (!yearA)
        return 1
      if (!yearB)
        return -1
      return yearB.localeCompare(yearA)
    }
    return a.name.localeCompare(b.name)
  })

  return result
}

export async function createDocumentFolder(
  supabase: SupabaseClient,
  input: CreateDocumentFolderInput,
  createdBy: string,
): Promise<DocumentFolderDTO> {
  if (input.parent_id) {
    const parentRes = await supabase
      .from('document_folders')
      .select('id')
      .eq('id', input.parent_id)
      .maybeSingle()

    if (isMissingFoldersSchemaError(parentRes.error)) {
      throw createError({ statusCode: 400, message: FOLDER_MIGRATION_HINT })
    }
    if (parentRes.error) {
      throw createError({ statusCode: 500, message: parentRes.error.message })
    }
    if (!parentRes.data) {
      throw createError({ statusCode: 404, message: 'Parent folder not found' })
    }
  }

  const normalizedYear = input.academic_year ? normalizeAcademicYear(input.academic_year) : null

  const { data, error } = await supabase
    .from('document_folders')
    .insert({
      name: input.name,
      parent_id: input.parent_id ?? null,
      grade: input.grade ?? null,
      academic_year: normalizedYear,
      class_id: input.class_id ?? null,
      is_public: Boolean(input.is_public),
      created_by: createdBy,
    })
    .select('id, name, parent_id, grade, academic_year, class_id, is_public, created_at, updated_at')
    .single()

  if (isMissingFoldersSchemaError(error)) {
    throw createError({ statusCode: 400, message: FOLDER_MIGRATION_HINT })
  }
  if (error || !data) {
    throw createError({ statusCode: 500, message: error?.message || 'Failed to create folder' })
  }

  const classMap = data.class_id ? await listClassSummariesMap(supabase) : undefined
  return normalizeFolderRow(data as RawFolderRow, { classMap })
}

export async function updateDocumentFolder(
  supabase: SupabaseClient,
  id: string,
  input: UpdateDocumentFolderInput,
): Promise<DocumentFolderDTO> {
  const { data: allRows, error: listErr } = await supabase
    .from('document_folders')
    .select('id, parent_id')

  if (isMissingFoldersSchemaError(listErr)) {
    throw createError({ statusCode: 400, message: FOLDER_MIGRATION_HINT })
  }
  if (listErr) {
    throw createError({ statusCode: 500, message: listErr.message })
  }

  const folderRows = (allRows ?? []) as Array<{ id: string, parent_id: string | null }>
  const parentById = new Map<string, string | null>()
  for (const row of folderRows) {
    parentById.set(row.id, row.parent_id ?? null)
  }

  if (!parentById.has(id)) {
    throw createError({ statusCode: 404, message: 'Folder not found' })
  }

  if (input.parent_id !== undefined && input.parent_id !== null) {
    if (!parentById.has(input.parent_id)) {
      throw createError({ statusCode: 404, message: 'Target parent folder not found' })
    }
    let cursor: string | null = input.parent_id
    const visited = new Set<string>()
    while (cursor) {
      if (cursor === id) {
        throw createError({
          statusCode: 400,
          message: 'Cannot move a folder inside itself or one of its subfolders.',
        })
      }
      if (visited.has(cursor))
        break
      visited.add(cursor)
      cursor = parentById.get(cursor) ?? null
    }
  }

  const updateFields: Record<string, unknown> = {}
  if (input.name !== undefined)
    updateFields.name = input.name
  if (input.parent_id !== undefined)
    updateFields.parent_id = input.parent_id
  if (input.grade !== undefined)
    updateFields.grade = input.grade || null
  if (input.academic_year !== undefined)
    updateFields.academic_year = input.academic_year ? normalizeAcademicYear(input.academic_year) : null
  if (input.class_id !== undefined)
    updateFields.class_id = input.class_id
  if (input.is_public !== undefined)
    updateFields.is_public = input.is_public

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const now = new Date().toISOString()
  updateFields.updated_at = now

  const { data: updated, error: updateErr } = await supabase
    .from('document_folders')
    .update(updateFields)
    .eq('id', id)
    .select('id, name, parent_id, grade, academic_year, class_id, is_public, created_at, updated_at')
    .maybeSingle()

  if (updateErr) {
    throw createError({ statusCode: 500, message: updateErr.message })
  }
  if (!updated) {
    throw createError({ statusCode: 404, message: 'Folder not found' })
  }

  if (input.is_public !== undefined && input.cascadeVisibility) {
    const childrenMap = new Map<string, string[]>()
    for (const row of folderRows) {
      if (row.parent_id) {
        const list = childrenMap.get(row.parent_id) ?? []
        list.push(row.id)
        childrenMap.set(row.parent_id, list)
      }
    }

    const descendantIds: string[] = []
    const queue = [...(childrenMap.get(id) ?? [])]
    const seen = new Set<string>([id])
    while (queue.length > 0) {
      const next = queue.shift()!
      if (seen.has(next))
        continue
      seen.add(next)
      descendantIds.push(next)
      for (const child of childrenMap.get(next) ?? []) {
        queue.push(child)
      }
    }

    if (descendantIds.length > 0) {
      const { error: childFolderErr } = await supabase
        .from('document_folders')
        .update({ is_public: input.is_public, updated_at: now })
        .in('id', descendantIds)

      if (childFolderErr && !isMissingFoldersSchemaError(childFolderErr)) {
        throw createError({ statusCode: 500, message: childFolderErr.message })
      }
    }

    const allAffectedFolderIds = [id, ...descendantIds]
    const { error: docsErr } = await supabase
      .from('documents')
      .update({ is_public: input.is_public })
      .in('folder_id', allAffectedFolderIds)

    if (docsErr && !isMissingFoldersSchemaError(docsErr)) {
      throw createError({ statusCode: 500, message: docsErr.message })
    }
  }

  const all = await listDocumentFolders(supabase)
  const match = all.find(f => f.id === id)
  if (match)
    return match

  const classMap = updated.class_id ? await listClassSummariesMap(supabase) : undefined
  return normalizeFolderRow(updated as RawFolderRow, { classMap })
}

export async function deleteDocumentFolder(supabase: SupabaseClient, id: string) {
  const { data: allFolders, error: lookupErr } = await supabase
    .from('document_folders')
    .select('id, parent_id, is_public, class_id, grade')

  if (isMissingFoldersSchemaError(lookupErr)) {
    throw createError({ statusCode: 400, message: FOLDER_MIGRATION_HINT })
  }
  if (lookupErr) {
    throw createError({ statusCode: 500, message: lookupErr.message })
  }

  const folderRows = (allFolders ?? []) as Array<{
    id: string
    parent_id: string | null
    is_public: boolean
    class_id: string | null
    grade: string | null
  }>
  const folder = folderRows.find(f => f.id === id)
  if (!folder) {
    throw createError({ statusCode: 404, message: 'Folder not found' })
  }

  const targetParentId = folder.parent_id ?? null
  const classMap = await listClassSummariesMap(supabase)
  const effectiveScopes = computeEffectiveFolderScopes(folderRows, classMap)
  const deletedScope = effectiveScopes.get(id)

  const now = new Date().toISOString()
  const childFolders = folderRows.filter(f => f.parent_id === id)
  if (childFolders.length > 0) {
    if (deletedScope && !deletedScope.is_public && (deletedScope.class_id || deletedScope.grade)) {
      for (const child of childFolders) {
        const childPatch: Record<string, unknown> = {
          parent_id: targetParentId,
          updated_at: now,
        }
        if (!child.is_public && !child.class_id) {
          if (deletedScope.class_id)
            childPatch.class_id = deletedScope.class_id
          if (!child.grade && deletedScope.grade)
            childPatch.grade = deletedScope.grade
        }
        const { error: moveChildErr } = await supabase
          .from('document_folders')
          .update(childPatch)
          .eq('id', child.id)
        if (moveChildErr) {
          throw createError({ statusCode: 500, message: moveChildErr.message })
        }
      }
    }
    else {
      const { error: moveChildrenErr } = await supabase
        .from('document_folders')
        .update({ parent_id: targetParentId, updated_at: now })
        .eq('parent_id', id)

      if (moveChildrenErr) {
        throw createError({ statusCode: 500, message: moveChildrenErr.message })
      }
    }
  }

  if (deletedScope && !deletedScope.is_public && (deletedScope.class_id || deletedScope.grade)) {
    const { data: childDocs, error: docsLookupErr } = await supabase
      .from('documents')
      .select('id, is_public, class_id, grade')
      .eq('folder_id', id)

    if (docsLookupErr && !isMissingFoldersSchemaError(docsLookupErr)) {
      throw createError({ statusCode: 500, message: docsLookupErr.message })
    }

    for (const doc of (childDocs ?? []) as Array<{ id: string, is_public?: boolean | null, class_id?: string | null, grade?: string | null }>) {
      const docPatch: Record<string, unknown> = { folder_id: targetParentId }
      if (!doc.is_public && !doc.class_id) {
        if (deletedScope.class_id)
          docPatch.class_id = deletedScope.class_id
        if (!doc.grade && deletedScope.grade)
          docPatch.grade = deletedScope.grade
      }
      const { error: moveDocErr } = await supabase
        .from('documents')
        .update(docPatch)
        .eq('id', doc.id)
      if (moveDocErr && !isMissingFoldersSchemaError(moveDocErr)) {
        throw createError({ statusCode: 500, message: moveDocErr.message })
      }
    }
  }
  else {
    const { error: moveDocsErr } = await supabase
      .from('documents')
      .update({ folder_id: targetParentId })
      .eq('folder_id', id)

    if (moveDocsErr && !isMissingFoldersSchemaError(moveDocsErr)) {
      throw createError({ statusCode: 500, message: moveDocsErr.message })
    }
  }

  const { error: deleteErr } = await supabase
    .from('document_folders')
    .delete()
    .eq('id', id)

  if (deleteErr) {
    throw createError({ statusCode: 500, message: deleteErr.message })
  }

  return { ok: true, movedToParentId: targetParentId }
}
