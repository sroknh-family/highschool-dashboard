import { z } from 'zod'

export const patchApprovalSchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  role: z.enum(['admin', 'student']).optional(),
  studentId: z.string().uuid('Invalid student ID').nullable().optional(),
})

export type PatchApprovalInput = z.infer<typeof patchApprovalSchema>
