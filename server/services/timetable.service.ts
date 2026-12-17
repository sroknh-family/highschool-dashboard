import type { CreateTimetableEventInput, UpdateTimetableEventInput } from '#shared/schemas/timetable'
import type { TimetableColor, TimetableEventDTO, TimetableListResponseDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { TIMETABLE_COLORS } from '#shared/schemas/timetable'
import { timeToMinutes } from '#shared/utils/timetable'
import { createError } from 'h3'

const TIMETABLE_MIGRATION_HINT = 'Timetable table is not set up yet. Please run supabase/migrations/0015_timetable_events.sql in Supabase SQL Editor first.'
const TIMETABLE_COLUMNS = 'id, teacher_id, title, note, color, start_time, end_time, event_date, repeat_days, created_at, updated_at'

interface RawTimetableRow {
  id: string
  teacher_id: string
  title: string
  note: string | null
  color: string | null
  start_time: string
  end_time: string
  event_date: string | null
  repeat_days: number[] | null
  created_at: string
  updated_at: string
}

export function isMissingTimetableTableError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || /timetable_events|does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function normalizeColor(raw: string | null | undefined): TimetableColor {
  const val = String(raw || '').trim() as TimetableColor
  return (TIMETABLE_COLORS as readonly string[]).includes(val) ? val : 'blue'
}

function normalizeTimetableRow(row: RawTimetableRow): TimetableEventDTO {
  const repeatDays = Array.isArray(row.repeat_days) && row.repeat_days.length > 0
    ? [...new Set(row.repeat_days.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
    : null

  return {
    id: row.id,
    teacher_id: row.teacher_id,
    title: row.title,
    note: row.note ?? null,
    color: normalizeColor(row.color),
    start_time: String(row.start_time || '').slice(0, 5),
    end_time: String(row.end_time || '').slice(0, 5),
    event_date: row.event_date ? String(row.event_date).slice(0, 10) : null,
    repeat_days: repeatDays,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function listTimetableEvents(
  supabase: SupabaseClient,
  teacherId: string,
): Promise<TimetableListResponseDTO> {
  const { data, error } = await supabase
    .from('timetable_events')
    .select(TIMETABLE_COLUMNS)
    .eq('teacher_id', teacherId)
    .order('start_time', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) {
    if (isMissingTimetableTableError(error)) {
      return { items: [], migrationMissing: true }
    }
    console.error('[timetable.service] list failed:', error.message)
    throw createError({ statusCode: 500, message: 'Failed to load timetable events' })
  }

  return {
    items: ((data ?? []) as RawTimetableRow[]).map(normalizeTimetableRow),
    migrationMissing: false,
  }
}

export async function createTimetableEvent(
  supabase: SupabaseClient,
  teacherId: string,
  input: CreateTimetableEventInput,
): Promise<TimetableEventDTO> {
  const { data, error } = await supabase
    .from('timetable_events')
    .insert({
      teacher_id: teacherId,
      title: input.title,
      note: input.note?.trim() || null,
      color: input.color,
      start_time: input.start_time,
      end_time: input.end_time,
      event_date: input.event_date ?? null,
      repeat_days: input.repeat_days ?? null,
    })
    .select(TIMETABLE_COLUMNS)
    .single()

  if (error || !data) {
    if (isMissingTimetableTableError(error)) {
      throw createError({ statusCode: 400, message: TIMETABLE_MIGRATION_HINT })
    }
    console.error('[timetable.service] create failed:', error?.message)
    throw createError({ statusCode: 500, message: 'Failed to create time block' })
  }

  return normalizeTimetableRow(data as RawTimetableRow)
}

export async function updateTimetableEvent(
  supabase: SupabaseClient,
  teacherId: string,
  id: string,
  input: UpdateTimetableEventInput,
): Promise<TimetableEventDTO> {
  const { data: existingRaw, error: lookupError } = await supabase
    .from('timetable_events')
    .select(TIMETABLE_COLUMNS)
    .eq('id', id)
    .eq('teacher_id', teacherId)
    .maybeSingle()

  if (lookupError) {
    if (isMissingTimetableTableError(lookupError)) {
      throw createError({ statusCode: 400, message: TIMETABLE_MIGRATION_HINT })
    }
    console.error('[timetable.service] lookup failed:', lookupError.message)
    throw createError({ statusCode: 500, message: 'Failed to load time block' })
  }

  if (!existingRaw) {
    throw createError({ statusCode: 404, message: 'Time block not found' })
  }

  const existing = normalizeTimetableRow(existingRaw as RawTimetableRow)

  const nextStart = input.start_time ?? existing.start_time
  const nextEnd = input.end_time ?? existing.end_time
  if (timeToMinutes(nextEnd) <= timeToMinutes(nextStart)) {
    throw createError({ statusCode: 400, message: 'End time must be after start time' })
  }

  let nextEventDate = input.event_date !== undefined ? input.event_date : existing.event_date
  let nextRepeatDays = input.repeat_days !== undefined ? input.repeat_days : existing.repeat_days

  if (input.event_date && input.repeat_days === undefined) {
    nextRepeatDays = null
  }
  else if (Array.isArray(input.repeat_days) && input.repeat_days.length > 0 && input.event_date === undefined) {
    nextEventDate = null
  }

  const hasDate = Boolean(nextEventDate)
  const hasRepeat = Array.isArray(nextRepeatDays) && nextRepeatDays.length > 0
  if (hasDate === hasRepeat) {
    throw createError({ statusCode: 400, message: 'Time block must have either a date or weekly repeat days' })
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  }
  if (input.title !== undefined)
    patch.title = input.title
  if (input.note !== undefined)
    patch.note = input.note?.trim() || null
  if (input.color !== undefined)
    patch.color = input.color
  if (input.start_time !== undefined)
    patch.start_time = input.start_time
  if (input.end_time !== undefined)
    patch.end_time = input.end_time
  if (input.event_date !== undefined || (Array.isArray(input.repeat_days) && input.repeat_days.length > 0))
    patch.event_date = nextEventDate
  if (input.repeat_days !== undefined || Boolean(input.event_date))
    patch.repeat_days = nextRepeatDays

  const { data: updated, error: updateError } = await supabase
    .from('timetable_events')
    .update(patch)
    .eq('id', id)
    .eq('teacher_id', teacherId)
    .select(TIMETABLE_COLUMNS)
    .maybeSingle()

  if (updateError) {
    console.error('[timetable.service] update failed:', updateError.message)
    throw createError({ statusCode: 500, message: 'Failed to update time block' })
  }
  if (!updated) {
    throw createError({ statusCode: 404, message: 'Time block not found' })
  }

  return normalizeTimetableRow(updated as RawTimetableRow)
}

export async function deleteTimetableEvent(
  supabase: SupabaseClient,
  teacherId: string,
  id: string,
): Promise<{ ok: true }> {
  const { data, error } = await supabase
    .from('timetable_events')
    .delete()
    .eq('id', id)
    .eq('teacher_id', teacherId)
    .select('id')
    .maybeSingle()

  if (error) {
    if (isMissingTimetableTableError(error)) {
      throw createError({ statusCode: 400, message: TIMETABLE_MIGRATION_HINT })
    }
    console.error('[timetable.service] delete failed:', error.message)
    throw createError({ statusCode: 500, message: 'Failed to delete time block' })
  }

  if (!data) {
    throw createError({ statusCode: 404, message: 'Time block not found' })
  }

  return { ok: true }
}
