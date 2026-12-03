import type { CreateStudentInput, UpdateStudentInput } from '#shared/schemas/students'
import type { StudentDetailDTO, StudentDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

export async function listStudents(supabase: SupabaseClient, search?: string): Promise<StudentDTO[]> {
  const { data, error } = await supabase
    .from('students')
    .select('id, full_name, contact, active, app_user_id, created_at, app_users(id, name, username, status)')
    .order('active', { ascending: false })
    .order('full_name', { ascending: true })

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  const students: StudentDTO[] = (data ?? []).map((row) => {
    const linked = Array.isArray(row.app_users) ? row.app_users[0] : row.app_users
    return {
      id: row.id,
      full_name: row.full_name,
      contact: row.contact,
      active: row.active,
      app_user_id: row.app_user_id,
      created_at: row.created_at,
      linkedUser: linked ?? null,
    }
  })

  const q = String(search || '').trim().toLowerCase()
  if (!q)
    return students

  return students.filter((s) => {
    const nameMatch = s.full_name.toLowerCase().includes(q)
    const contactMatch = (s.contact || '').toLowerCase().includes(q)
    const tgMatch = (s.linkedUser?.username || '').toLowerCase().includes(q)
    return nameMatch || contactMatch || tgMatch
  })
}

export async function createStudent(supabase: SupabaseClient, input: CreateStudentInput) {
  const { data, error } = await supabase
    .from('students')
    .insert({
      full_name: input.full_name,
      contact: input.contact || null,
      active: true,
    })
    .select('id, full_name, contact, active, app_user_id, created_at')
    .single()

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
}

export async function getStudentDetail(supabase: SupabaseClient, studentId: string): Promise<StudentDetailDTO> {
  const [studentRes, attendanceRes, paymentsRes] = await Promise.all([
    supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, created_at, app_users(id, name, username, status)')
      .eq('id', studentId)
      .maybeSingle(),
    supabase
      .from('attendance')
      .select('id, status, class_sessions(id, session_date, topic)')
      .eq('student_id', studentId),
    supabase
      .from('payments')
      .select('id, period, amount, currency, status, paid_at, note')
      .eq('student_id', studentId)
      .order('period', { ascending: false }),
  ])

  if (studentRes.error)
    throw createError({ statusCode: 500, message: studentRes.error.message })
  if (!studentRes.data)
    throw createError({ statusCode: 404, message: 'Student not found' })

  const linked = Array.isArray(studentRes.data.app_users)
    ? studentRes.data.app_users[0]
    : studentRes.data.app_users

  const attendanceHistory = (attendanceRes.data ?? [])
    .map((row) => {
      const session = Array.isArray(row.class_sessions) ? row.class_sessions[0] : row.class_sessions
      return {
        id: row.id,
        status: row.status,
        sessionDate: session?.session_date ?? '',
        topic: session?.topic ?? '',
      }
    })
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))

  return {
    student: {
      id: studentRes.data.id,
      full_name: studentRes.data.full_name,
      contact: studentRes.data.contact,
      active: studentRes.data.active,
      app_user_id: studentRes.data.app_user_id,
      created_at: studentRes.data.created_at,
      linkedUser: linked ?? null,
    },
    attendanceHistory,
    payments: paymentsRes.data ?? [],
  }
}

export async function updateStudent(supabase: SupabaseClient, studentId: string, input: UpdateStudentInput) {
  const updateFields: Record<string, unknown> = {}
  if (input.full_name !== undefined)
    updateFields.full_name = input.full_name
  if (input.contact !== undefined)
    updateFields.contact = input.contact || null
  if (input.active !== undefined)
    updateFields.active = input.active
  if (input.app_user_id !== undefined)
    updateFields.app_user_id = input.app_user_id

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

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
}

export async function deleteStudent(supabase: SupabaseClient, studentId: string) {
  const { error } = await supabase
    .from('students')
    .delete()
    .eq('id', studentId)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
}
