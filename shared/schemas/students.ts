import { z } from 'zod'

export const createStudentSchema = z.object({
  full_name: z.string().trim().min(1, 'Full name is required').max(120),
  contact: z.string().trim().max(120).nullable().optional(),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
})

export const updateStudentSchema = z.object({
  full_name: z.string().trim().min(1).max(120).optional(),
  contact: z.string().trim().max(120).nullable().optional(),
  active: z.boolean().optional(),
  app_user_id: z.string().uuid().nullable().optional(),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
})

export type CreateStudentInput = z.infer<typeof createStudentSchema>
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>
