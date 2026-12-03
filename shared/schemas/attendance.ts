import { z } from 'zod'

export const attendanceDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date (YYYY-MM-DD)')

export const saveAttendanceSchema = z.object({
  sessionDate: attendanceDateSchema,
  topic: z.string().trim().max(200).nullable().optional(),
  records: z.array(z.object({
    studentId: z.string().uuid('Invalid student ID'),
    status: z.enum(['present', 'absent', 'late']),
  })),
})

export type SaveAttendanceInput = z.infer<typeof saveAttendanceSchema>
