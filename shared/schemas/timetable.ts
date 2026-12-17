import { z } from 'zod'

export const TIMETABLE_COLORS = ['blue', 'emerald', 'amber', 'rose', 'violet', 'slate'] as const

export const timetableColorSchema = z.enum(TIMETABLE_COLORS)

export const timeStringSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/, 'Use HH:MM 24-hour time format')
  .transform(val => val.slice(0, 5))

export const dateStringSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number)
    if (!y || !m || !d)
      return false
    const dt = new Date(Date.UTC(y, m - 1, d))
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  }, 'Invalid calendar date')

export const repeatDaysSchema = z
  .array(z.coerce.number().int().min(0).max(6))
  .min(1, 'Select at least one repeat day')
  .max(7)
  .transform(arr => [...new Set(arr)].sort((a, b) => a - b))

function timeToMinutesLocal(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

export const createTimetableEventSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120, 'Title must be 120 characters or less'),
  note: z.string().trim().max(500, 'Note must be 500 characters or less').nullable().optional(),
  color: timetableColorSchema.default('blue'),
  start_time: timeStringSchema,
  end_time: timeStringSchema,
  event_date: dateStringSchema.nullable().optional(),
  repeat_days: repeatDaysSchema.nullable().optional(),
}).superRefine((data, ctx) => {
  if (timeToMinutesLocal(data.end_time) <= timeToMinutesLocal(data.start_time)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end_time'],
      message: 'End time must be after start time',
    })
  }

  const hasDate = Boolean(data.event_date)
  const hasRepeat = Array.isArray(data.repeat_days) && data.repeat_days.length > 0
  if (hasDate === hasRepeat) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [hasDate ? 'repeat_days' : 'event_date'],
      message: 'Specify either a date or weekly repeat days, not both',
    })
  }
})

export const updateTimetableEventSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120, 'Title must be 120 characters or less').optional(),
  note: z.string().trim().max(500, 'Note must be 500 characters or less').nullable().optional(),
  color: timetableColorSchema.optional(),
  start_time: timeStringSchema.optional(),
  end_time: timeStringSchema.optional(),
  event_date: dateStringSchema.nullable().optional(),
  repeat_days: repeatDaysSchema.nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.start_time && data.end_time && timeToMinutesLocal(data.end_time) <= timeToMinutesLocal(data.start_time)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end_time'],
      message: 'End time must be after start time',
    })
  }

  const hasDate = typeof data.event_date === 'string' && data.event_date.length > 0
  const hasRepeat = Array.isArray(data.repeat_days) && data.repeat_days.length > 0
  if (hasDate && hasRepeat) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['repeat_days'],
      message: 'Cannot set both a one-off date and weekly repeat days',
    })
  }
  if (data.event_date === null && data.repeat_days === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['event_date'],
      message: 'Specify either a date or weekly repeat days',
    })
  }
})

export const upsertClassOverrideSchema = z.object({
  class_id: z.string().uuid('Invalid class ID'),
  original_date: dateStringSchema,
  status: z.enum(['cancelled', 'rescheduled']),
  reason: z.string().trim().max(300, 'Reason must be 300 characters or less').nullable().optional(),
  makeup_date: dateStringSchema.nullable().optional(),
  makeup_start_time: timeStringSchema.nullable().optional(),
  makeup_end_time: timeStringSchema.nullable().optional(),
  notify_announcement: z.boolean().optional().default(true),
}).superRefine((data, ctx) => {
  if (data.status === 'rescheduled') {
    if (!data.makeup_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['makeup_date'],
        message: 'Make-up date is required when rescheduling',
      })
    }
    if (!data.makeup_start_time) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['makeup_start_time'],
        message: 'Make-up start time is required',
      })
    }
    if (!data.makeup_end_time) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['makeup_end_time'],
        message: 'Make-up end time is required',
      })
    }
    if (
      data.makeup_start_time
      && data.makeup_end_time
      && timeToMinutesLocal(data.makeup_end_time) <= timeToMinutesLocal(data.makeup_start_time)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['makeup_end_time'],
        message: 'Make-up end time must be after start time',
      })
    }
  }
}).transform(data => (
  data.status === 'cancelled'
    ? { ...data, makeup_date: null, makeup_start_time: null, makeup_end_time: null }
    : data
))

export type CreateTimetableEventInput = z.infer<typeof createTimetableEventSchema>
export type UpdateTimetableEventInput = z.infer<typeof updateTimetableEventSchema>
export type UpsertClassOverrideInput = z.infer<typeof upsertClassOverrideSchema>
