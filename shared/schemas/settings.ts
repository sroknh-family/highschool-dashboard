import { normalizeAcademicYear } from '#shared/constants/content'
import { z } from 'zod'

export const updateSchoolSettingsSchema = z.object({
  school_name: z.string().trim().min(1, 'School name is required').max(120).optional(),
  teacher_name: z.string().trim().max(120).nullable().optional(),
  default_currency: z.enum(['USD', 'KHR']).optional(),
  exchange_rate_khr: z.coerce.number().min(100, 'Exchange rate must be at least 100').max(100000).optional(),
  default_language: z.enum(['en', 'km']).optional(),
  default_due_day: z.coerce.number().int().min(1).max(28).optional(),
  payment_methods: z.array(z.enum(['cash', 'bank_transfer', 'khqr'])).min(1, 'Select at least one payment method').optional(),
  academic_year: z.preprocess(
    val => (typeof val === 'string' ? normalizeAcademicYear(val) : val),
    z.string().trim().min(1).max(32),
  ).optional(),
})

export type UpdateSchoolSettingsInput = z.infer<typeof updateSchoolSettingsSchema>
