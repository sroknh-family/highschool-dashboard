import { z } from 'zod'

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/

export const studentGenderSchema = z.enum(['male', 'female', 'other'])

export const createStudentSchema = z.object({
  student_code: z.string().trim().max(32).nullable().optional(),
  full_name: z.string().trim().min(1, 'Full name is required').max(120),
  gender: studentGenderSchema.nullable().optional(),
  contact: z.string().trim().max(120).nullable().optional(),
  parent_phone: z.string().trim().max(60).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  enrollment_date: z.string().regex(isoDateRegex, 'Invalid enrollment date (YYYY-MM-DD)').nullable().optional(),
  study_time: z.string().trim().max(120).nullable().optional(),
  custom_fee_override: z.coerce.number().min(0).max(50_000_000).nullable().optional(),
  discount_amount: z.coerce.number().min(0).max(50_000_000).optional(),
  is_free_tuition: z.boolean().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
  class_ids: z.array(z.string().uuid('Invalid class ID')).max(20).optional(),
})

export const updateStudentSchema = z.object({
  student_code: z.string().trim().max(32).nullable().optional(),
  full_name: z.string().trim().min(1).max(120).optional(),
  gender: studentGenderSchema.nullable().optional(),
  contact: z.string().trim().max(120).nullable().optional(),
  parent_phone: z.string().trim().max(60).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  enrollment_date: z.string().regex(isoDateRegex, 'Invalid enrollment date (YYYY-MM-DD)').nullable().optional(),
  study_time: z.string().trim().max(120).nullable().optional(),
  custom_fee_override: z.coerce.number().min(0).max(50_000_000).nullable().optional(),
  discount_amount: z.coerce.number().min(0).max(50_000_000).optional(),
  is_free_tuition: z.boolean().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional(),
  app_user_id: z.string().uuid().nullable().optional(),
  class_id: z.string().uuid('Invalid class ID').nullable().optional(),
  class_ids: z.array(z.string().uuid('Invalid class ID')).max(20).optional(),
  add_class_id: z.string().uuid('Invalid class ID').optional(),
  remove_class_id: z.string().uuid('Invalid class ID').optional(),
})

export const updateStudentSelfProfileSchema = z.object({
  full_name: z.string().trim().min(1, 'Full name is required').max(120),
  contact: z.string().trim().max(120).nullable().optional(),
  parent_phone: z.string().trim().max(60).nullable().optional(),
  gender: studentGenderSchema.nullable().optional(),
  address: z.string().trim().max(240).nullable().optional(),
})

export type CreateStudentInput = z.infer<typeof createStudentSchema>
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>
export type UpdateStudentSelfProfileInput = z.infer<typeof updateStudentSelfProfileSchema>
