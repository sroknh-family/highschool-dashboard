import { z } from 'zod'

export const patchApprovalSchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  role: z.enum(['admin', 'student']).optional(),
  studentId: z.string().uuid('Invalid student ID').nullable().optional(),
  createStudent: z.object({
    full_name: z.string().trim().min(1, 'Student name is required').max(120),
    contact: z.string().trim().max(120).nullable().optional(),
    class_id: z.string().uuid('Invalid class ID').nullable().optional(),
  }).optional(),
})

export type PatchApprovalInput = z.infer<typeof patchApprovalSchema>
