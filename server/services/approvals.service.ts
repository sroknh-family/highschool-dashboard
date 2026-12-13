import type { PatchApprovalInput } from '#shared/schemas/approvals'
import type { ApprovalsResponseDTO, StudentLinkOptionDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatStudentCode } from '#shared/utils/tuition'
import { createError } from 'h3'
import { isMissingClassesSchemaError, listClassSummariesMap } from './classes.service'

const CLASS_MIGRATION_HINT = 'Assigning a class requires running supabase/migrations/0005_class_grade_and_student_class.sql in Supabase SQL Editor first.'

function isMissingStudentCodeColumn(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /student_code|does not exist|schema cache/i.test(err.message || '')
}

async function generateStudentCode(supabase: SupabaseClient): Promise<string | null> {
  const year = new Date().getUTCFullYear()
  const prefix = `STU-${year}-`
  const { data, error } = await supabase
    .from('students')
    .select('student_code')

  if (error) {
    if (isMissingStudentCodeColumn(error))
      return null
    return null
  }

  let maxSeq = 0
  for (const row of data ?? []) {
    const code = String((row as { student_code?: string | null }).student_code || '')
    if (!code.startsWith(prefix))
      continue
    const num = Number(code.slice(prefix.length))
    if (Number.isInteger(num) && num > maxSeq)
      maxSeq = num
  }
  return formatStudentCode(year, maxSeq + 1)
}

export async function listApprovals(
  supabase: SupabaseClient,
  currentUserId: string,
): Promise<ApprovalsResponseDTO> {
  const [usersRes, primaryStudentsRes, classMap] = await Promise.all([
    supabase
      .from('app_users')
      .select('id, telegram_id, name, username, photo_url, role, status, created_at, last_login_at, approved_at')
      .order('created_at', { ascending: false }),
    supabase
      .from('students')
      .select('id, full_name, active, app_user_id, class_id')
      .order('full_name', { ascending: true }),
    listClassSummariesMap(supabase),
  ])

  if (usersRes.error)
    throw createError({ statusCode: 500, message: usersRes.error.message })

  let rawStudents: Array<{
    id: string
    full_name: string
    active: boolean
    app_user_id: string | null
    class_id?: string | null
  }>

  if (isMissingClassesSchemaError(primaryStudentsRes.error)) {
    const fallbackStudentsRes = await supabase
      .from('students')
      .select('id, full_name, active, app_user_id')
      .order('full_name', { ascending: true })

    if (fallbackStudentsRes.error)
      throw createError({ statusCode: 500, message: fallbackStudentsRes.error.message })
    rawStudents = fallbackStudentsRes.data ?? []
  }
  else {
    if (primaryStudentsRes.error)
      throw createError({ statusCode: 500, message: primaryStudentsRes.error.message })
    rawStudents = primaryStudentsRes.data ?? []
  }

  const students: StudentLinkOptionDTO[] = rawStudents.map((s) => {
    const classId = s.class_id ?? null
    return {
      id: s.id,
      full_name: s.full_name,
      active: s.active,
      app_user_id: s.app_user_id,
      class_id: classId,
      classInfo: classId ? (classMap.get(classId) ?? null) : null,
    }
  })

  const statusOrder: Record<string, number> = { pending: 0, approved: 1, rejected: 2 }
  const users = [...(usersRes.data ?? [])].sort((a, b) => {
    const diff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9)
    if (diff !== 0)
      return diff
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  })

  return {
    currentUserId,
    users,
    students,
  }
}

export async function updateApproval(
  supabase: SupabaseClient,
  currentUserId: string,
  targetUserId: string,
  input: PatchApprovalInput,
) {
  if (
    targetUserId === currentUserId
    && (input.role === 'student' || (input.status !== undefined && input.status !== 'approved'))
  ) {
    throw createError({ statusCode: 400, message: 'You cannot demote or reject your own admin account.' })
  }

  const updateFields: Record<string, unknown> = {}
  if (input.role !== undefined)
    updateFields.role = input.role
  if (input.status !== undefined) {
    updateFields.status = input.status
    if (input.status === 'approved') {
      updateFields.approved_by = currentUserId
      updateFields.approved_at = new Date().toISOString()
    }
    else {
      updateFields.approved_by = null
      updateFields.approved_at = null
    }
  }

  const needsUnlink = input.createStudent !== undefined || input.studentId !== undefined

  if (Object.keys(updateFields).length > 0 && needsUnlink) {
    const [userUpdateRes, unlinkRes] = await Promise.all([
      supabase
        .from('app_users')
        .update(updateFields)
        .eq('id', targetUserId)
        .select('id')
        .maybeSingle(),
      supabase
        .from('students')
        .update({ app_user_id: null })
        .eq('app_user_id', targetUserId),
    ])

    if (userUpdateRes.error)
      throw createError({ statusCode: 500, message: userUpdateRes.error.message })
    if (!userUpdateRes.data)
      throw createError({ statusCode: 404, message: 'User not found' })
    if (unlinkRes.error)
      throw createError({ statusCode: 500, message: unlinkRes.error.message })
  }
  else {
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

    if (needsUnlink) {
      const { error: unlinkError } = await supabase
        .from('students')
        .update({ app_user_id: null })
        .eq('app_user_id', targetUserId)

      if (unlinkError)
        throw createError({ statusCode: 500, message: unlinkError.message })
    }
  }

  let createdStudent: Record<string, unknown> | null = null

  if (input.createStudent !== undefined) {
    const studentCode = await generateStudentCode(supabase)
    const insertPayload: Record<string, unknown> = {
      full_name: input.createStudent.full_name,
      contact: input.createStudent.contact || null,
      active: true,
      app_user_id: targetUserId,
      class_id: input.createStudent.class_id ?? null,
    }
    if (studentCode) {
      insertPayload.student_code = studentCode
    }

    const { data: insertedStudent, error: insertError } = await supabase
      .from('students')
      .insert(insertPayload)
      .select('id, full_name, contact, active, app_user_id, class_id')
      .single()

    if (isMissingClassesSchemaError(insertError)) {
      if (input.createStudent.class_id)
        throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })

      const noClassPayload: Record<string, unknown> = {
        full_name: input.createStudent.full_name,
        contact: input.createStudent.contact || null,
        active: true,
        app_user_id: targetUserId,
      }
      if (studentCode)
        noClassPayload.student_code = studentCode

      const noClassInsert = await supabase
        .from('students')
        .insert(noClassPayload)
        .select('id, full_name, contact, active, app_user_id')
        .single()

      if (!noClassInsert.error) {
        createdStudent = {
          ...noClassInsert.data,
          class_id: null,
        }
      }
      else if (isMissingStudentCodeColumn(noClassInsert.error)) {
        const fallbackInsert = await supabase
          .from('students')
          .insert({
            full_name: input.createStudent.full_name,
            contact: input.createStudent.contact || null,
            active: true,
            app_user_id: targetUserId,
          })
          .select('id, full_name, contact, active, app_user_id')
          .single()

        if (fallbackInsert.error)
          throw createError({ statusCode: 500, message: fallbackInsert.error.message })

        createdStudent = {
          ...fallbackInsert.data,
          class_id: null,
        }
      }
      else {
        throw createError({ statusCode: 500, message: noClassInsert.error.message })
      }
    }
    else if (insertError && isMissingStudentCodeColumn(insertError)) {
      const retryNoCode = await supabase
        .from('students')
        .insert({
          full_name: input.createStudent.full_name,
          contact: input.createStudent.contact || null,
          active: true,
          app_user_id: targetUserId,
          class_id: input.createStudent.class_id ?? null,
        })
        .select('id, full_name, contact, active, app_user_id, class_id')
        .single()

      if (retryNoCode.error)
        throw createError({ statusCode: 500, message: retryNoCode.error.message })
      createdStudent = retryNoCode.data
    }
    else {
      if (insertError)
        throw createError({ statusCode: 500, message: insertError.message })

      createdStudent = insertedStudent
    }
  }
  else if (input.studentId !== undefined && input.studentId !== null) {
    const { data: linked, error: linkError } = await supabase
      .from('students')
      .update({ app_user_id: targetUserId })
      .eq('id', input.studentId)
      .select('id')
      .maybeSingle()

    if (linkError)
      throw createError({ statusCode: 500, message: linkError.message })
    if (!linked)
      throw createError({ statusCode: 404, message: 'Student record not found' })
  }

  return createdStudent ? { ok: true, student: createdStudent } : { ok: true }
}

export async function deleteAppUser(
  supabase: SupabaseClient,
  currentUserId: string,
  targetUserId: string,
  opts: { deleteLinkedStudent?: boolean } = {},
) {
  if (targetUserId === currentUserId) {
    throw createError({ statusCode: 400, message: 'You cannot delete your own account.' })
  }

  if (opts.deleteLinkedStudent) {
    const { data: linkedStudents, error: lookupError } = await supabase
      .from('students')
      .select('id')
      .eq('app_user_id', targetUserId)

    if (lookupError)
      throw createError({ statusCode: 500, message: lookupError.message })

    const studentIds = (linkedStudents ?? []).map(s => s.id)
    if (studentIds.length > 0) {
      const [payDelRes, attDelRes] = await Promise.all([
        supabase.from('payments').delete().in('student_id', studentIds),
        supabase.from('attendance').delete().in('student_id', studentIds),
      ])
      if (payDelRes.error)
        throw createError({ statusCode: 500, message: payDelRes.error.message })
      if (attDelRes.error && !['42P01', 'PGRST205'].includes(attDelRes.error.code || ''))
        throw createError({ statusCode: 500, message: attDelRes.error.message })

      const { error: stuDelError } = await supabase
        .from('students')
        .delete()
        .in('id', studentIds)

      if (stuDelError)
        throw createError({ statusCode: 500, message: stuDelError.message })
    }
  }
  else {
    const { error: unlinkError } = await supabase
      .from('students')
      .update({ app_user_id: null })
      .eq('app_user_id', targetUserId)

    if (unlinkError)
      throw createError({ statusCode: 500, message: unlinkError.message })
  }

  const [approvedRes, docsRes, annRes] = await Promise.all([
    supabase.from('app_users').update({ approved_by: null }).eq('approved_by', targetUserId),
    supabase.from('documents').update({ uploaded_by: null }).eq('uploaded_by', targetUserId),
    supabase.from('announcements').update({ created_by: null }).eq('created_by', targetUserId),
  ])

  if (approvedRes.error)
    throw createError({ statusCode: 500, message: approvedRes.error.message })
  if (docsRes.error)
    throw createError({ statusCode: 500, message: docsRes.error.message })
  if (annRes.error)
    throw createError({ statusCode: 500, message: annRes.error.message })

  const { data: deletedRows, error } = await supabase
    .from('app_users')
    .delete()
    .eq('id', targetUserId)
    .select('id')

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }
  if (!deletedRows || deletedRows.length === 0) {
    throw createError({ statusCode: 404, message: 'User not found' })
  }

  return { ok: true, deletedId: targetUserId }
}
