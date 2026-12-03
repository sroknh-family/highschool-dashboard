/**
 * POST /api/schedule
 * Adds a recurring weekly schedule slot. Admin only.
 */
import { z } from 'zod'

const createScheduleSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid start time (HH:MM)'),
  end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid end time (HH:MM)'),
  room: z.string().trim().max(100).nullable().optional(),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createScheduleSchema)

  const supabase = createSupabaseAdmin(event)
  const { data, error } = await supabase
    .from('class_schedule')
    .insert({
      weekday: body.weekday,
      start_time: body.start_time,
      end_time: body.end_time,
      room: body.room || null,
    })
    .select('id, weekday, start_time, end_time, room')
    .single()

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
})
