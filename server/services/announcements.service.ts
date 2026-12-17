import type { CreateAnnouncementInput, UpdateAnnouncementInput } from '#shared/schemas/announcements'
import type { AnnouncementCategory, AnnouncementDTO, ClassSummaryDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import { listClassSummariesMap } from './classes.service'

const CLASS_MIGRATION_HINT = 'Assigning an announcement to a class requires running supabase/migrations/0005_class_grade_and_student_class.sql in Supabase SQL Editor first.'
const SCHEDULE_MIGRATION_HINT = 'Scheduling an announcement or targeting multiple classes requires running supabase/migrations/0016_class_overrides_and_announcement_schedule.sql in Supabase SQL Editor first.'

interface AnnouncementRow {
  id: string
  title: string
  body: string
  category?: string | null
  class_id?: string | null
  target_class_ids?: string[] | null
  pinned: boolean
  published: boolean
  event_date?: string | null
  start_time?: string | null
  end_time?: string | null
  created_at: string
  updated_at?: string | null
}

const FULL_ANNOUNCEMENT_COLUMNS = 'id, title, body, category, class_id, target_class_ids, pinned, published, event_date, start_time, end_time, created_at, updated_at'
const ANNOUNCEMENT_SELECT_LADDER = [
  FULL_ANNOUNCEMENT_COLUMNS,
  'id, title, body, category, class_id, pinned, published, event_date, start_time, end_time, created_at, updated_at',
  'id, title, body, category, class_id, pinned, published, created_at, updated_at',
  'id, title, body, category, pinned, published, created_at, updated_at',
  'id, title, body, pinned, published, created_at',
] as const

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

function resolveTargetClassFields(
  targetClassIds: string[] | null | undefined,
  classId: string | null | undefined,
): { class_id: string | null, target_class_ids: string[] | null } | null {
  if (targetClassIds !== undefined) {
    const unique = [...new Set((targetClassIds ?? []).filter(Boolean))]
    return {
      class_id: unique.length === 1 ? unique[0]! : null,
      target_class_ids: unique.length > 0 ? unique : null,
    }
  }
  if (classId !== undefined) {
    return {
      class_id: classId,
      target_class_ids: classId ? [classId] : null,
    }
  }
  return null
}

function getAnnouncementTargetIds(item: Pick<AnnouncementDTO, 'class_id' | 'target_class_ids'>): string[] {
  if (item.target_class_ids?.length)
    return item.target_class_ids
  return item.class_id ? [item.class_id] : []
}

function normalizeAnnouncement(
  row: AnnouncementRow,
  classMap?: Map<string, ClassSummaryDTO>,
): AnnouncementDTO {
  const explicitTargets = Array.isArray(row.target_class_ids)
    ? [...new Set(row.target_class_ids.filter(Boolean))]
    : []
  const targetIds = explicitTargets.length > 0
    ? explicitTargets
    : (row.class_id ? [row.class_id] : [])
  const targetClasses = classMap
    ? targetIds
        .map(id => classMap.get(id))
        .filter((cls): cls is ClassSummaryDTO => Boolean(cls))
    : []
  const primaryClassId = row.class_id ?? (targetIds.length === 1 ? targetIds[0]! : null)

  return {
    id: row.id,
    title: row.title,
    body: row.body,
    category: (row.category || 'general') as AnnouncementCategory,
    class_id: primaryClassId,
    classInfo: primaryClassId && classMap ? (classMap.get(primaryClassId) ?? null) : null,
    target_class_ids: targetIds,
    targetClasses,
    pinned: row.pinned,
    published: row.published,
    event_date: row.event_date ? String(row.event_date).slice(0, 10) : null,
    start_time: row.start_time ? String(row.start_time).slice(0, 5) : null,
    end_time: row.end_time ? String(row.end_time).slice(0, 5) : null,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at,
  }
}

export async function listAnnouncements(
  supabase: SupabaseClient,
  opts: { includeDrafts: boolean, q?: string, category?: string, classId?: string, allowedClassIds?: string[] | null },
): Promise<AnnouncementDTO[]> {
  const classMap = await listClassSummariesMap(supabase)
  let rawRows: AnnouncementRow[] = []
  let resolved = false

  for (const columns of ANNOUNCEMENT_SELECT_LADDER) {
    let query = supabase
      .from('announcements')
      .select(columns)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })

    if (!opts.includeDrafts)
      query = query.eq('published', true)

    const res = await query
    if (!res.error) {
      rawRows = (res.data ?? []) as unknown as AnnouncementRow[]
      resolved = true
      break
    }
    if (!isMissingColumnError(res.error)) {
      throw createError({ statusCode: 500, message: res.error.message })
    }
  }

  if (!resolved) {
    throw createError({ statusCode: 500, message: 'Failed to load announcements' })
  }

  let items = rawRows.map(row => normalizeAnnouncement(row, classMap))

  if (opts.allowedClassIds !== undefined && opts.allowedClassIds !== null) {
    const allowed = new Set(opts.allowedClassIds)
    items = items.filter((a) => {
      const targets = getAnnouncementTargetIds(a)
      return targets.length === 0 || targets.some(id => allowed.has(id))
    })
  }

  const category = String(opts.category || '').trim()
  if (category && category !== 'all') {
    items = items.filter(a => a.category === category)
  }

  const classId = String(opts.classId || '').trim()
  if (classId === 'unassigned') {
    items = items.filter(a => getAnnouncementTargetIds(a).length === 0)
  }
  else if (classId && classId !== 'all') {
    items = items.filter(a => getAnnouncementTargetIds(a).includes(classId))
  }

  const q = String(opts.q || '').trim().toLowerCase()
  if (q) {
    items = items.filter(a =>
      a.title.toLowerCase().includes(q)
      || a.body.toLowerCase().includes(q)
      || (a.classInfo?.subject || '').toLowerCase().includes(q)
      || (a.classInfo?.grade || '').toLowerCase().includes(q)
      || (a.targetClasses?.some(cls =>
        (cls.group_name || '').toLowerCase().includes(q)
        || cls.subject.toLowerCase().includes(q)
        || (cls.grade || '').toLowerCase().includes(q),
      ) ?? false),
    )
  }

  return items
}

export async function createAnnouncement(
  supabase: SupabaseClient,
  userId: string,
  input: CreateAnnouncementInput,
): Promise<AnnouncementDTO> {
  const targetFields = resolveTargetClassFields(input.target_class_ids, input.class_id)
  const resolvedClassId = targetFields?.class_id ?? null
  const resolvedTargetIds = targetFields?.target_class_ids ?? null

  const primaryRes = await supabase
    .from('announcements')
    .insert({
      title: input.title,
      body: input.body,
      category: input.category,
      class_id: resolvedClassId,
      target_class_ids: resolvedTargetIds,
      pinned: input.pinned,
      published: input.published,
      event_date: input.event_date ?? null,
      start_time: input.start_time ?? null,
      end_time: input.end_time ?? null,
      created_by: userId,
    })
    .select(FULL_ANNOUNCEMENT_COLUMNS)
    .single()

  if (isMissingColumnError(primaryRes.error)) {
    if (
      input.event_date
      || input.start_time
      || input.end_time
      || (resolvedTargetIds && resolvedTargetIds.length > 1)
    ) {
      throw createError({ statusCode: 400, message: SCHEDULE_MIGRATION_HINT })
    }

    const withClassRes = await supabase
      .from('announcements')
      .insert({
        title: input.title,
        body: input.body,
        category: input.category,
        class_id: resolvedClassId,
        pinned: input.pinned,
        published: input.published,
        created_by: userId,
      })
      .select('id, title, body, category, class_id, pinned, published, created_at, updated_at')
      .single()

    if (!withClassRes.error && withClassRes.data) {
      const classMap = withClassRes.data.class_id ? await listClassSummariesMap(supabase) : undefined
      return normalizeAnnouncement(withClassRes.data, classMap)
    }

    if (resolvedClassId) {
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

  const hasTargets = Boolean(primaryRes.data.class_id || primaryRes.data.target_class_ids?.length)
  const classMap = hasTargets ? await listClassSummariesMap(supabase) : undefined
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

  const targetFields = resolveTargetClassFields(input.target_class_ids, input.class_id)
  if (targetFields) {
    updateFields.class_id = targetFields.class_id
    updateFields.target_class_ids = targetFields.target_class_ids
  }

  if (input.pinned !== undefined)
    updateFields.pinned = input.pinned
  if (input.published !== undefined)
    updateFields.published = input.published
  if (input.event_date !== undefined)
    updateFields.event_date = input.event_date
  if (input.start_time !== undefined)
    updateFields.start_time = input.start_time
  if (input.end_time !== undefined)
    updateFields.end_time = input.end_time

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const primaryRes = await supabase
    .from('announcements')
    .update({ ...updateFields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(FULL_ANNOUNCEMENT_COLUMNS)
    .maybeSingle()

  if (isMissingColumnError(primaryRes.error)) {
    if (
      input.event_date
      || input.start_time
      || input.end_time
      || (targetFields?.target_class_ids && targetFields.target_class_ids.length > 1)
    ) {
      throw createError({ statusCode: 400, message: SCHEDULE_MIGRATION_HINT })
    }

    const withClassFields = { ...updateFields }
    delete withClassFields.event_date
    delete withClassFields.start_time
    delete withClassFields.end_time
    delete withClassFields.target_class_ids

    if (Object.keys(withClassFields).length > 0) {
      const withClassRes = await supabase
        .from('announcements')
        .update({ ...withClassFields, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('id, title, body, category, class_id, pinned, published, created_at, updated_at')
        .maybeSingle()

      if (!withClassRes.error) {
        if (!withClassRes.data)
          throw createError({ statusCode: 404, message: 'Announcement not found' })
        const classMap = withClassRes.data.class_id ? await listClassSummariesMap(supabase) : undefined
        return normalizeAnnouncement(withClassRes.data, classMap)
      }
      if (!isMissingColumnError(withClassRes.error)) {
        throw createError({ statusCode: 500, message: withClassRes.error.message })
      }
    }

    if (targetFields?.class_id) {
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

  const hasTargets = Boolean(primaryRes.data.class_id || primaryRes.data.target_class_ids?.length)
  const classMap = hasTargets ? await listClassSummariesMap(supabase) : undefined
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
