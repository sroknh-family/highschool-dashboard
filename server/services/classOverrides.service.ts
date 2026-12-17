import type { UpsertClassOverrideInput } from '#shared/schemas/timetable'
import type {
  ClassOverridesResponseDTO,
  ClassOverrideStatus,
  ClassSessionOverrideDTO,
  ClassSummaryDTO,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatClassDisplayName } from '#shared/constants/content'
import { formatClockTime } from '#shared/utils/classSchedule'
import { createError } from 'h3'
import { createAnnouncement } from './announcements.service'
import { listClassSummariesMap } from './classes.service'

const OVERRIDES_MIGRATION_HINT = 'Class session overrides require running supabase/migrations/0016_class_overrides_and_announcement_schedule.sql in Supabase SQL Editor first.'
const OVERRIDE_COLUMNS = 'id, class_id, original_date, status, reason, makeup_date, makeup_start_time, makeup_end_time, created_at, updated_at'

interface RawOverrideRow {
  id: string
  class_id: string
  original_date: string
  status: string
  reason: string | null
  makeup_date: string | null
  makeup_start_time: string | null
  makeup_end_time: string | null
  created_at: string
  updated_at: string
}

export function isMissingOverridesTableError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || /class_session_overrides|does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function normalizeOverrideRow(
  row: RawOverrideRow,
  classMap?: Map<string, ClassSummaryDTO>,
): ClassSessionOverrideDTO {
  return {
    id: row.id,
    class_id: row.class_id,
    classInfo: classMap?.get(row.class_id) ?? null,
    original_date: String(row.original_date || '').slice(0, 10),
    status: (row.status === 'rescheduled' ? 'rescheduled' : 'cancelled') as ClassOverrideStatus,
    reason: row.reason ?? null,
    makeup_date: row.makeup_date ? String(row.makeup_date).slice(0, 10) : null,
    makeup_start_time: row.makeup_start_time ? String(row.makeup_start_time).slice(0, 5) : null,
    makeup_end_time: row.makeup_end_time ? String(row.makeup_end_time).slice(0, 5) : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function listClassSessionOverrides(
  supabase: SupabaseClient,
  opts: { allowedClassIds?: string[] | null } = {},
): Promise<ClassOverridesResponseDTO> {
  if (opts.allowedClassIds && opts.allowedClassIds.length === 0) {
    return { items: [], migrationMissing: false }
  }

  let query = supabase
    .from('class_session_overrides')
    .select(OVERRIDE_COLUMNS)
    .order('original_date', { ascending: false })

  if (opts.allowedClassIds && opts.allowedClassIds.length > 0) {
    query = query.in('class_id', opts.allowedClassIds)
  }

  const [res, classMap] = await Promise.all([
    query,
    listClassSummariesMap(supabase),
  ])

  if (res.error) {
    if (isMissingOverridesTableError(res.error)) {
      return { items: [], migrationMissing: true }
    }
    console.error('[classOverrides.service] list failed:', res.error.message)
    throw createError({ statusCode: 500, message: 'Failed to load class overrides' })
  }

  return {
    items: ((res.data ?? []) as RawOverrideRow[]).map(row => normalizeOverrideRow(row, classMap)),
    migrationMissing: false,
  }
}

export async function upsertClassSessionOverride(
  supabase: SupabaseClient,
  adminUserId: string,
  input: UpsertClassOverrideInput,
): Promise<ClassSessionOverrideDTO> {
  const classMap = await listClassSummariesMap(supabase)
  const cls = classMap.get(input.class_id)
  if (!cls) {
    throw createError({ statusCode: 404, message: 'Class not found' })
  }

  const nowIso = new Date().toISOString()
  const payload = {
    class_id: input.class_id,
    original_date: input.original_date,
    status: input.status,
    reason: input.reason?.trim() || null,
    makeup_date: input.status === 'rescheduled' ? (input.makeup_date ?? null) : null,
    makeup_start_time: input.status === 'rescheduled' ? (input.makeup_start_time ?? null) : null,
    makeup_end_time: input.status === 'rescheduled' ? (input.makeup_end_time ?? null) : null,
    created_by: adminUserId,
    updated_at: nowIso,
  }

  const { data, error } = await supabase
    .from('class_session_overrides')
    .upsert(payload, { onConflict: 'class_id,original_date' })
    .select(OVERRIDE_COLUMNS)
    .single()

  if (error || !data) {
    if (isMissingOverridesTableError(error)) {
      throw createError({ statusCode: 400, message: OVERRIDES_MIGRATION_HINT })
    }
    console.error('[classOverrides.service] upsert failed:', error?.message)
    throw createError({ statusCode: 500, message: 'Failed to save class schedule change' })
  }

  if (input.notify_announcement !== false) {
    const classLabel = formatClassDisplayName(cls)
    const reasonText = input.reason?.trim() ? `\nReason: ${input.reason.trim()}` : ''
    try {
      if (input.status === 'cancelled') {
        await createAnnouncement(supabase, adminUserId, {
          title: `Class Cancelled (${classLabel} · ${input.original_date})`,
          body: `The ${classLabel} session on ${input.original_date} is cancelled.${reasonText}\nA make-up class date will be scheduled soon.`,
          category: 'schedule',
          class_id: input.class_id,
          pinned: false,
          published: true,
        })
      }
      else if (input.makeup_date && input.makeup_start_time && input.makeup_end_time) {
        const timeRange = `${formatClockTime(input.makeup_start_time)} – ${formatClockTime(input.makeup_end_time)}`
        await createAnnouncement(supabase, adminUserId, {
          title: `Make-up Class (${classLabel} · ${input.makeup_date})`,
          body: `The ${classLabel} session from ${input.original_date} has been moved to ${input.makeup_date} (${timeRange}).${reasonText}`,
          category: 'schedule',
          class_id: input.class_id,
          pinned: false,
          published: true,
        })
      }
    }
    catch {
      // Best-effort notice creation; override itself succeeded
    }
  }

  return normalizeOverrideRow(data as RawOverrideRow, classMap)
}

export async function deleteClassSessionOverride(
  supabase: SupabaseClient,
  id: string,
): Promise<{ ok: true }> {
  const { data, error } = await supabase
    .from('class_session_overrides')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle()

  if (error) {
    if (isMissingOverridesTableError(error)) {
      throw createError({ statusCode: 400, message: OVERRIDES_MIGRATION_HINT })
    }
    console.error('[classOverrides.service] delete failed:', error.message)
    throw createError({ statusCode: 500, message: 'Failed to restore class schedule' })
  }

  if (!data) {
    throw createError({ statusCode: 404, message: 'Class schedule override not found' })
  }

  return { ok: true }
}
