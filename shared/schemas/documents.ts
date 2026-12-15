import { normalizeAcademicYear } from '#shared/constants/content'
import { z } from 'zod'
import { classGradeSchema } from './classes'

export const documentCategorySchema = z.enum(['general', 'notes', 'homework', 'exam', 'syllabus'])
export const documentGradeSchema = classGradeSchema
export const academicYearSchema = z.preprocess(
  val => (typeof val === 'string' ? normalizeAcademicYear(val) : val),
  z.string().trim().min(4, 'Academic year is required').max(32),
)

export const createDocumentFolderSchema = z.object({
  name: z.string().trim().min(1, 'Folder name is required').max(120),
  parent_id: z.string().uuid().nullable().optional(),
  grade: documentGradeSchema.nullable().optional(),
  academic_year: academicYearSchema.nullable().optional(),
  class_id: z.string().uuid().nullable().optional(),
  is_public: z.boolean().optional().default(false),
})

export const updateDocumentFolderSchema = createDocumentFolderSchema
  .partial()
  .extend({
    cascadeVisibility: z.boolean().optional(),
  })

export const updateDocumentSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  category: documentCategorySchema.optional(),
  class_id: z.string().uuid().nullable().optional(),
  grade: documentGradeSchema.nullable().optional(),
  academic_year: academicYearSchema.nullable().optional(),
  folder_id: z.string().uuid().nullable().optional(),
  is_public: z.boolean().optional(),
})

export type CreateDocumentFolderInput = z.infer<typeof createDocumentFolderSchema>
export type UpdateDocumentFolderInput = z.infer<typeof updateDocumentFolderSchema>
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>
