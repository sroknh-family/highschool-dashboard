import { z } from 'zod'

export const attendanceDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date (YYYY-MM-DD)')
export const attendanceMonthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'Invalid month (YYYY-MM)')
export const attendanceStatusSchema = z.enum(['present', 'late', 'absent'])

export const saveAttendanceSchema = z.object({
  date: attendanceDateSchema,
  classId: z.string().uuid('Invalid class ID').nullable().optional(),
  records: z.array(z.object({
    studentId: z.string().uuid('Invalid student ID'),
    status: attendanceStatusSchema,
    note: z.string().trim().max(300).nullable().optional(),
  })).min(1, 'At least one attendance record is required').max(500),
})

export type SaveAttendanceInput = z.infer<typeof saveAttendanceSchema>
