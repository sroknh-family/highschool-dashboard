import { z } from 'zod'

export const createScheduleSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid start time (HH:MM)'),
  end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Invalid end time (HH:MM)'),
  room: z.string().trim().max(100).nullable().optional(),
})

export type CreateScheduleInput = z.infer<typeof createScheduleSchema>
