import { z } from 'zod'

export const documentCategorySchema = z.enum(['general', 'notes', 'homework', 'exam', 'syllabus'])

export const updateDocumentSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  category: documentCategorySchema.optional(),
  class_id: z.string().uuid().nullable().optional(),
})

export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>
