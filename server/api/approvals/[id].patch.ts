/**
 * PATCH /api/approvals/:id
 * Approves/rejects a Telegram user, updates their role, and/or links them to a student record.
 */
import { z } from 'zod'

const patchApprovalSchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  role: z.enum(['admin', 'student']).optional(),
  studentId: uuidSchema.nullable().optional(),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const targetUserId = parseUuidParam(event, 'id')
  const body = await parseBody(event, patchApprovalSchema)

  if (
    targetUserId === currentUser.userId
    && (body.role === 'student' || (body.status !== undefined && body.status !== 'approved'))
  ) {
    throw createError({ statusCode: 400, message: 'You cannot demote or reject your own admin account.' })
  }

  const supabase = createSupabaseAdmin(event)

  const updateFields: Record<string, unknown> = {}
  if (body.role !== undefined)
    updateFields.role = body.role
  if (body.status !== undefined) {
    updateFields.status = body.status
    if (body.status === 'approved') {
      updateFields.approved_by = currentUser.userId
      updateFields.approved_at = new Date().toISOString()
    }
    else {
      updateFields.approved_by = null
      updateFields.approved_at = null
    }
  }

  if (Object.keys(updateFields).length > 0) {
    const { data, error } = await supabase
      .from('app_users')
      .update(updateFields)
      .eq('id', targetUserId)
      .select('id')
      .maybeSingle()

    if (error)
      throw createError({ statusCode: 500, message: error.message })
    if (!data)
      throw createError({ statusCode: 404, message: 'User not found' })
  }

  // Update student <-> app_user link if studentId was provided (including null to unlink)
  if (body.studentId !== undefined) {
    const { error: unlinkError } = await supabase
      .from('students')
      .update({ app_user_id: null })
      .eq('app_user_id', targetUserId)

    if (unlinkError)
      throw createError({ statusCode: 500, message: unlinkError.message })

    if (body.studentId !== null) {
      const { data: linked, error: linkError } = await supabase
        .from('students')
        .update({ app_user_id: targetUserId })
        .eq('id', body.studentId)
        .select('id')
        .maybeSingle()

      if (linkError)
        throw createError({ statusCode: 500, message: linkError.message })
      if (!linked)
        throw createError({ statusCode: 404, message: 'Student record not found' })
    }
  }

  return { ok: true }
})
