import type { CreateScheduleInput } from '#shared/schemas/schedule'
import type { ScheduleSlotDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

export async function listSchedule(supabase: SupabaseClient): Promise<ScheduleSlotDTO[]> {
  const { data, error } = await supabase
    .from('class_schedule')
    .select('id, weekday, start_time, end_time, room')
    .order('weekday', { ascending: true })
    .order('start_time', { ascending: true })

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data ?? []
}

export async function createScheduleSlot(supabase: SupabaseClient, input: CreateScheduleInput): Promise<ScheduleSlotDTO> {
  const { data, error } = await supabase
    .from('class_schedule')
    .insert({
      weekday: input.weekday,
      start_time: input.start_time,
      end_time: input.end_time,
      room: input.room || null,
    })
    .select('id, weekday, start_time, end_time, room')
    .single()

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
}

export async function deleteScheduleSlot(supabase: SupabaseClient, id: string) {
  const { error } = await supabase
    .from('class_schedule')
    .delete()
    .eq('id', id)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
}
