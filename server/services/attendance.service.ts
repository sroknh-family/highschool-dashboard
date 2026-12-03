import type { SaveAttendanceInput } from '#shared/schemas/attendance'
import type { AttendanceSessionDTO, AttendanceStatus } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

export async function getAttendanceByDate(
  supabase: SupabaseClient,
  sessionDate: string,
): Promise<AttendanceSessionDTO> {
  const [studentsRes, sessionRes] = await Promise.all([
    supabase
      .from('students')
      .select('id, full_name, active')
      .eq('active', true)
      .order('full_name', { ascending: true }),
    supabase
      .from('class_sessions')
      .select('id, session_date, topic')
      .eq('session_date', sessionDate)
      .maybeSingle(),
  ])

  if (studentsRes.error)
    throw createError({ statusCode: 500, message: studentsRes.error.message })
  if (sessionRes.error)
    throw createError({ statusCode: 500, message: sessionRes.error.message })

  const statusMap = new Map<string, string>()
  if (sessionRes.data?.id) {
    const { data: attRows, error: attError } = await supabase
      .from('attendance')
      .select('student_id, status')
      .eq('session_id', sessionRes.data.id)

    if (attError)
      throw createError({ statusCode: 500, message: attError.message })

    for (const row of attRows ?? []) {
      statusMap.set(row.student_id, row.status)
    }
  }

  return {
    sessionDate,
    sessionId: sessionRes.data?.id ?? null,
    topic: sessionRes.data?.topic ?? '',
    saved: Boolean(sessionRes.data?.id),
    records: (studentsRes.data ?? []).map(student => ({
      studentId: student.id,
      fullName: student.full_name,
      active: student.active,
      status: (statusMap.get(student.id) || 'present') as AttendanceStatus,
    })),
  }
}

export async function saveAttendanceBulk(supabase: SupabaseClient, input: SaveAttendanceInput) {
  const { data: session, error: sessionError } = await supabase
    .from('class_sessions')
    .upsert(
      {
        session_date: input.sessionDate,
        topic: input.topic || null,
      },
      { onConflict: 'session_date' },
    )
    .select('id, session_date, topic')
    .single()

  if (sessionError || !session) {
    throw createError({ statusCode: 500, message: sessionError?.message || 'Failed to save session' })
  }

  if (input.records.length > 0) {
    const rows = input.records.map(r => ({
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
    savedCount: input.records.length,
  }
}
