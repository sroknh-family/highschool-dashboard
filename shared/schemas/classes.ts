import { z } from 'zod'

export const createClassSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(120),
  teacher_name: z.string().trim().min(1, 'Teacher name is required').max(120),
  schedule_time: z.string().trim().min(1, 'Class time is required').max(120),
  price: z.coerce.number().min(0, 'Price must be 0 or more').max(100000),
  currency: z.string().trim().min(1).max(10).default('USD'),
  description: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional().default(true),
})

export const updateClassSchema = createClassSchema.partial()

export type CreateClassInput = z.infer<typeof createClassSchema>
export type UpdateClassInput = z.infer<typeof updateClassSchema>
