/**
 * PATCH /api/students/:id
 * Updates a student's name, contact, active flag, or linked Telegram account. Admin only.
 */
import { z } from 'zod'

const updateStudentSchema = z.object({
  full_name: z.string().trim().min(1).max(120).optional(),
  contact: z.string().trim().max(120).nullable().optional(),
  active: z.boolean().optional(),
  app_user_id: uuidSchema.nullable().optional(),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateStudentSchema)

  const updateFields: Record<string, unknown> = {}
  if (body.full_name !== undefined)
    updateFields.full_name = body.full_name
  if (body.contact !== undefined)
    updateFields.contact = body.contact || null
  if (body.active !== undefined)
    updateFields.active = body.active
  if (body.app_user_id !== undefined)
    updateFields.app_user_id = body.app_user_id

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const supabase = createSupabaseAdmin(event)
  const { data, error } = await supabase
    .from('students')
    .update(updateFields)
    .eq('id', studentId)
    .select('id, full_name, contact, active, app_user_id, created_at')
    .maybeSingle()

  if (error)
    throw createError({ statusCode: 500, message: error.message })
  if (!data)
    throw createError({ statusCode: 404, message: 'Student not found' })

  return data
})
