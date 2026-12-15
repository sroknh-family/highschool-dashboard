import { CLASS_GRADES, CLASS_SUBJECTS, normalizeClassSubject } from '#shared/constants/content'
import { z } from 'zod'

const subjectValues = CLASS_SUBJECTS.map(s => s.value) as [string, ...string[]]
const gradeValues = CLASS_GRADES.map(g => g.value) as [string, ...string[]]

export const classSubjectSchema = z.preprocess(
  val => (typeof val === 'string' ? normalizeClassSubject(val) : val),
  z.enum(subjectValues, { message: 'Subject must be Chemistry or Mathematic' }),
)

export const classGradeSchema = z.enum(gradeValues, { message: 'Invalid grade level' })

export const createClassSchema = z.object({
  subject: classSubjectSchema,
  grade: classGradeSchema,
  group_name: z.string().trim().max(120).nullable().optional(),
  teacher_name: z.string().trim().min(1, 'Teacher name is required').max(120),
  schedule_time: z.string().trim().min(1, 'Class time is required').max(120),
  price: z.coerce.number().min(0, 'Price must be 0 or more').max(50_000_000),
  currency: z.string().trim().min(1).max(10).default('USD'),
  description: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional().default(true),
})

export const updateClassSchema = createClassSchema.partial()

export type CreateClassInput = z.infer<typeof createClassSchema>
export type UpdateClassInput = z.infer<typeof updateClassSchema>
