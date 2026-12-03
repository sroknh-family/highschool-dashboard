/**
 * POST /api/students
 * Creates a new student record with minimal personal data. Admin only.
 */
import { z } from 'zod'

const createStudentSchema = z.object({
  full_name: z.string().trim().min(1, 'Full name is required').max(120),
  contact: z.string().trim().max(120).nullable().optional(),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createStudentSchema)

  const supabase = createSupabaseAdmin(event)
  const { data, error } = await supabase
    .from('students')
    .insert({
      full_name: body.full_name,
      contact: body.contact || null,
      active: true,
    })
    .select('id, full_name, contact, active, app_user_id, created_at')
    .single()

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
})
