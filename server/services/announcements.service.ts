import type { CreateAnnouncementInput, UpdateAnnouncementInput } from '#shared/schemas/announcements'
import type { AnnouncementCategory, AnnouncementDTO, ClassSummaryDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import { listClassSummariesMap } from './classes.service'

const CLASS_MIGRATION_HINT = 'Assigning an announcement to a class requires running supabase/migrations/0005_class_grade_and_student_class.sql in Supabase SQL Editor first.'

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

function normalizeAnnouncement(
  row: {
    id: string
    title: string
    body: string
    category?: string | null
    class_id?: string | null
    pinned: boolean
    published: boolean
    created_at: string
    updated_at?: string | null
  },
  classMap?: Map<string, ClassSummaryDTO>,
): AnnouncementDTO {
  const classId = row.class_id ?? null
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    category: (row.category || 'general') as AnnouncementCategory,
    class_id: classId,
    classInfo: classId && classMap ? (classMap.get(classId) ?? null) : null,
    pinned: row.pinned,
    published: row.published,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at,
  }
}

export async function listAnnouncements(
  supabase: SupabaseClient,
  opts: { includeDrafts: boolean, q?: string, category?: string, classId?: string, allowedClassIds?: string[] | null },
): Promise<AnnouncementDTO[]> {
  let query = supabase
    .from('announcements')
    .select('id, title, body, category, class_id, pinned, published, created_at, updated_at')
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: false })

  if (!opts.includeDrafts)
    query = query.eq('published', true)

  const [primaryRes, classMap] = await Promise.all([
    query,
    listClassSummariesMap(supabase),
  ])

  let rawRows: Array<{
    id: string
    title: string
    body: string
    category?: string | null
    class_id?: string | null
    pinned: boolean
    published: boolean
    created_at: string
    updated_at?: string | null
  }>

  if (isMissingColumnError(primaryRes.error)) {
    let withCatQuery = supabase
      .from('announcements')
      .select('id, title, body, category, pinned, published, created_at, updated_at')
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })

    if (!opts.includeDrafts)
      withCatQuery = withCatQuery.eq('published', true)

    const withCatRes = await withCatQuery
    if (!withCatRes.error) {
      rawRows = withCatRes.data ?? []
    }
    else if (isMissingColumnError(withCatRes.error)) {
      let fallbackQuery = supabase
        .from('announcements')
        .select('id, title, body, pinned, published, created_at')
        .order('pinned', { ascending: false })
        .order('created_at', { ascending: false })

      if (!opts.includeDrafts)
        fallbackQuery = fallbackQuery.eq('published', true)

      const fallbackRes = await fallbackQuery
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

  let items = rawRows.map(row => normalizeAnnouncement(row, classMap))

  if (opts.allowedClassIds !== undefined && opts.allowedClassIds !== null) {
    const allowed = new Set(opts.allowedClassIds)
    items = items.filter(a => a.class_id === null || allowed.has(a.class_id))
  }

  const category = String(opts.category || '').trim()
  if (category && category !== 'all') {
    items = items.filter(a => a.category === category)
  }

  const classId = String(opts.classId || '').trim()
  if (classId === 'unassigned') {
    items = items.filter(a => !a.class_id)
  }
  else if (classId && classId !== 'all') {
    items = items.filter(a => a.class_id === classId)
  }

  const q = String(opts.q || '').trim().toLowerCase()
  if (q) {
    items = items.filter(a =>
      a.title.toLowerCase().includes(q)
      || a.body.toLowerCase().includes(q)
      || (a.classInfo?.subject || '').toLowerCase().includes(q)
      || (a.classInfo?.grade || '').toLowerCase().includes(q),
    )
  }

  return items
}

export async function createAnnouncement(
  supabase: SupabaseClient,
  userId: string,
  input: CreateAnnouncementInput,
): Promise<AnnouncementDTO> {
  const primaryRes = await supabase
    .from('announcements')
    .insert({
      title: input.title,
      body: input.body,
      category: input.category,
      class_id: input.class_id ?? null,
      pinned: input.pinned,
      published: input.published,
      created_by: userId,
    })
    .select('id, title, body, category, class_id, pinned, published, created_at, updated_at')
    .single()

  if (isMissingColumnError(primaryRes.error)) {
    if (input.class_id) {
      throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })
    }

    const withCatRes = await supabase
      .from('announcements')
      .insert({
        title: input.title,
        body: input.body,
        category: input.category,
        pinned: input.pinned,
        published: input.published,
        created_by: userId,
      })
      .select('id, title, body, category, pinned, published, created_at, updated_at')
      .single()

    if (!withCatRes.error && withCatRes.data) {
      return normalizeAnnouncement(withCatRes.data)
    }

    const fallbackRes = await supabase
      .from('announcements')
      .insert({
        title: input.title,
        body: input.body,
        pinned: input.pinned,
        published: input.published,
        created_by: userId,
      })
      .select('id, title, body, pinned, published, created_at')
      .single()

    if (fallbackRes.error || !fallbackRes.data) {
      throw createError({ statusCode: 500, message: fallbackRes.error?.message || 'Failed to create announcement' })
    }
    return normalizeAnnouncement(fallbackRes.data)
  }

  if (primaryRes.error || !primaryRes.data) {
    throw createError({ statusCode: 500, message: primaryRes.error?.message || 'Failed to create announcement' })
  }

  const classMap = primaryRes.data.class_id ? await listClassSummariesMap(supabase) : undefined
  return normalizeAnnouncement(primaryRes.data, classMap)
}

export async function updateAnnouncement(
  supabase: SupabaseClient,
  id: string,
  input: UpdateAnnouncementInput,
): Promise<AnnouncementDTO> {
  const updateFields: Record<string, unknown> = {}
  if (input.title !== undefined)
    updateFields.title = input.title
  if (input.body !== undefined)
    updateFields.body = input.body
  if (input.category !== undefined)
    updateFields.category = input.category
  if (input.class_id !== undefined)
    updateFields.class_id = input.class_id
  if (input.pinned !== undefined)
    updateFields.pinned = input.pinned
  if (input.published !== undefined)
    updateFields.published = input.published

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const primaryRes = await supabase
    .from('announcements')
    .update({ ...updateFields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id, title, body, category, class_id, pinned, published, created_at, updated_at')
    .maybeSingle()

  if (isMissingColumnError(primaryRes.error)) {
    if (input.class_id !== undefined && input.class_id !== null) {
      throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })
    }

    const withCatFields: Record<string, unknown> = {}
    if (input.title !== undefined)
      withCatFields.title = input.title
    if (input.body !== undefined)
      withCatFields.body = input.body
    if (input.category !== undefined)
      withCatFields.category = input.category
    if (input.pinned !== undefined)
      withCatFields.pinned = input.pinned
    if (input.published !== undefined)
      withCatFields.published = input.published

    if (Object.keys(withCatFields).length > 0) {
      const withCatRes = await supabase
        .from('announcements')
        .update(withCatFields)
        .eq('id', id)
        .select('id, title, body, category, pinned, published, created_at, updated_at')
        .maybeSingle()

      if (!withCatRes.error) {
        if (!withCatRes.data)
          throw createError({ statusCode: 404, message: 'Announcement not found' })
        return normalizeAnnouncement(withCatRes.data)
      }
      if (!isMissingColumnError(withCatRes.error)) {
        throw createError({ statusCode: 500, message: withCatRes.error.message })
      }
    }

    const fallbackFields: Record<string, unknown> = {}
    if (input.title !== undefined)
      fallbackFields.title = input.title
    if (input.body !== undefined)
      fallbackFields.body = input.body
    if (input.pinned !== undefined)
      fallbackFields.pinned = input.pinned
    if (input.published !== undefined)
      fallbackFields.published = input.published

    if (Object.keys(fallbackFields).length === 0) {
      const existing = await supabase
        .from('announcements')
        .select('id, title, body, pinned, published, created_at')
        .eq('id', id)
        .maybeSingle()
      if (existing.error)
        throw createError({ statusCode: 500, message: existing.error.message })
      if (!existing.data)
        throw createError({ statusCode: 404, message: 'Announcement not found' })
      return normalizeAnnouncement(existing.data)
    }

    const fallbackRes = await supabase
      .from('announcements')
      .update(fallbackFields)
      .eq('id', id)
      .select('id, title, body, pinned, published, created_at')
      .maybeSingle()

    if (fallbackRes.error)
      throw createError({ statusCode: 500, message: fallbackRes.error.message })
    if (!fallbackRes.data)
      throw createError({ statusCode: 404, message: 'Announcement not found' })

    return normalizeAnnouncement(fallbackRes.data)
  }

  if (primaryRes.error)
    throw createError({ statusCode: 500, message: primaryRes.error.message })
  if (!primaryRes.data)
    throw createError({ statusCode: 404, message: 'Announcement not found' })

  const classMap = primaryRes.data.class_id ? await listClassSummariesMap(supabase) : undefined
  return normalizeAnnouncement(primaryRes.data, classMap)
}

export async function deleteAnnouncement(supabase: SupabaseClient, id: string) {
  const { error } = await supabase
    .from('announcements')
    .delete()
    .eq('id', id)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
}
