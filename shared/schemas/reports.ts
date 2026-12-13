import { z } from 'zod'

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/

export const reportQuerySchema = z.object({
  from: z.string().regex(isoDateRegex, 'Invalid from date (YYYY-MM-DD)').optional(),
  to: z.string().regex(isoDateRegex, 'Invalid to date (YYYY-MM-DD)').optional(),
  classId: z.string().uuid('Invalid class ID').optional(),
  studentId: z.string().uuid('Invalid student ID').optional(),
})

export type ReportQueryInput = z.infer<typeof reportQuerySchema>
