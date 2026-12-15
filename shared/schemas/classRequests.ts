import { z } from 'zod'

export const createClassRequestSchema = z.object({
  class_id: z.string().uuid('Please choose a valid class'),
  note: z.string().trim().max(300, 'Note must be 300 characters or less').optional().nullable(),
})

export const reviewClassRequestSchema = z.object({
  status: z.enum(['approved', 'rejected']),
})

export type CreateClassRequestInput = z.infer<typeof createClassRequestSchema>
export type ReviewClassRequestInput = z.infer<typeof reviewClassRequestSchema>
