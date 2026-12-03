/**
 * POST /api/attendance
 * Upserts the class session for `sessionDate` and saves ALL student attendance
 * statuses in a single bulk request. Admin only.
 */
import { z } from 'zod'

const saveAttendanceSchema = z.object({
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date (YYYY-MM-DD)'),
  topic: z.string().trim().max(200).nullable().optional(),
  records: z.array(z.object({
    studentId: uuidSchema,
    status: z.enum(['present', 'absent', 'late']),
  })),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, saveAttendanceSchema)

  const supabase = createSupabaseAdmin(event)

  // Upsert the session row by unique session_date
  const { data: session, error: sessionError } = await supabase
    .from('class_sessions')
    .upsert(
      {
        session_date: body.sessionDate,
        topic: body.topic || null,
      },
      { onConflict: 'session_date' },
    )
    .select('id, session_date, topic')
    .single()

  if (sessionError || !session) {
    throw createError({ statusCode: 500, message: sessionError?.message || 'Failed to save session' })
  }

  if (body.records.length > 0) {
    const rows = body.records.map(r => ({
      session_id: session.id,
      student_id: r.studentId,
      status: r.status,
    }))

    const { error: attError } = await supabase
      .from('attendance')
      .upsert(rows, { onConflict: 'session_id,student_id' })

    if (attError) {
      throw createError({ statusCode: 500, message: attError.message })
    }
  }

  return {
    ok: true,
    sessionId: session.id,
    savedCount: body.records.length,
  }
})
