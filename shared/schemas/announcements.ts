import { z } from 'zod'

export const announcementCategorySchema = z.enum(['general', 'homework', 'exam', 'schedule', 'reminder'])

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  body: z.string().trim().min(1, 'Body is required').max(5000),
  category: announcementCategorySchema.optional().default('general'),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
  pinned: z.boolean().optional().default(false),
  published: z.boolean().optional().default(true),
})

export const updateAnnouncementSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().min(1).max(5000).optional(),
  category: announcementCategorySchema.optional(),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
  pinned: z.boolean().optional(),
  published: z.boolean().optional(),
})

export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>
