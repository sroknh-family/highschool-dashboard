import { z } from 'zod'
import { dateStringSchema, timeStringSchema } from './timetable'

export const announcementCategorySchema = z.enum(['general', 'homework', 'exam', 'schedule', 'reminder'])

function timeToMinutesLocal(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

function validateScheduleFields(
  data: { event_date?: string | null, start_time?: string | null, end_time?: string | null },
  ctx: z.RefinementCtx,
) {
  const hasDate = Boolean(data.event_date)
  const hasStart = Boolean(data.start_time)
  const hasEnd = Boolean(data.end_time)
  const count = Number(hasDate) + Number(hasStart) + Number(hasEnd)

  if (count === 0)
    return

  if (count !== 3) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [!hasDate ? 'event_date' : !hasStart ? 'start_time' : 'end_time'],
      message: 'Scheduled announcements require date, start time, and end time',
    })
    return
  }

  if (timeToMinutesLocal(data.end_time!) <= timeToMinutesLocal(data.start_time!)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end_time'],
      message: 'End time must be after start time',
    })
  }
}

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  body: z.string().trim().min(1, 'Body is required').max(5000),
  category: announcementCategorySchema.optional().default('general'),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
  target_class_ids: z.array(z.string().uuid('Invalid class ID')).max(50).nullable().optional(),
  pinned: z.boolean().optional().default(false),
  published: z.boolean().optional().default(true),
  event_date: dateStringSchema.nullable().optional(),
  start_time: timeStringSchema.nullable().optional(),
  end_time: timeStringSchema.nullable().optional(),
}).superRefine(validateScheduleFields)

export const updateAnnouncementSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().min(1).max(5000).optional(),
  category: announcementCategorySchema.optional(),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
  target_class_ids: z.array(z.string().uuid('Invalid class ID')).max(50).nullable().optional(),
  pinned: z.boolean().optional(),
  published: z.boolean().optional(),
  event_date: dateStringSchema.nullable().optional(),
  start_time: timeStringSchema.nullable().optional(),
  end_time: timeStringSchema.nullable().optional(),
}).superRefine((data, ctx) => {
  const anyProvided = data.event_date !== undefined || data.start_time !== undefined || data.end_time !== undefined
  if (!anyProvided)
    return
  validateScheduleFields(data, ctx)
})

export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>
