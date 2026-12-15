import type { PatchApprovalInput } from '#shared/schemas/approvals'
import type { ApprovalsResponseDTO, ClassSummaryDTO, StudentLinkOptionDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatStudentCode } from '#shared/utils/tuition'
import { createError } from 'h3'
import { isMissingClassesSchemaError, listClassSummariesMap } from './classes.service'
import { fetchStudentClassIdsMap, setStudentClasses } from './studentClasses.service'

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

  const studentClassMap = await fetchStudentClassIdsMap(supabase, rawStudents)

  const students: StudentLinkOptionDTO[] = rawStudents.map((s) => {
    const classIds = studentClassMap.get(s.id) ?? (s.class_id ? [s.class_id] : [])
    const classes = classIds
      .map(cid => classMap.get(cid))
      .filter((c): c is ClassSummaryDTO => Boolean(c))
    const classId = classIds[0] ?? null
    return {
      id: s.id,
      full_name: s.full_name,
      active: s.active,
      app_user_id: s.app_user_id,
      class_id: classId,
      classIds,
      classInfo: classes[0] ?? null,
      classes,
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

async function insertStudentWithFallback(
  supabase: SupabaseClient,
  payload: {
    full_name: string
    contact: string | null
    app_user_id: string
    class_id: string | null
  },
): Promise<Record<string, unknown>> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const studentCode = await generateStudentCode(supabase)
    const insertPayload: Record<string, unknown> = {
      full_name: payload.full_name,
      contact: payload.contact || null,
      active: true,
      app_user_id: payload.app_user_id,
      class_id: payload.class_id ?? null,
    }
    if (studentCode)
      insertPayload.student_code = studentCode

    const { data: insertedStudent, error: insertError } = await supabase
      .from('students')
      .insert(insertPayload)
      .select('id, full_name, contact, active, app_user_id, class_id')
      .single()

    if (isMissingClassesSchemaError(insertError)) {
      if (payload.class_id)
        throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })

      const noClassPayload: Record<string, unknown> = {
        full_name: payload.full_name,
        contact: payload.contact || null,
        active: true,
        app_user_id: payload.app_user_id,
      }
      if (studentCode)
        noClassPayload.student_code = studentCode

      const noClassInsert = await supabase
        .from('students')
        .insert(noClassPayload)
        .select('id, full_name, contact, active, app_user_id')
        .single()

      if (!noClassInsert.error) {
        return {
          ...noClassInsert.data,
          class_id: null,
        }
      }

      if (noClassInsert.error.code === '23505' && studentCode && attempt < 2)
        continue

      if (isMissingStudentCodeColumn(noClassInsert.error)) {
        const fallbackInsert = await supabase
          .from('students')
          .insert({
            full_name: payload.full_name,
            contact: payload.contact || null,
            active: true,
            app_user_id: payload.app_user_id,
          })
          .select('id, full_name, contact, active, app_user_id')
          .single()

        if (fallbackInsert.error)
          throw createError({ statusCode: 500, message: fallbackInsert.error.message })

        return {
          ...fallbackInsert.data,
          class_id: null,
        }
      }

      throw createError({ statusCode: 500, message: noClassInsert.error.message })
    }

    if (insertError?.code === '23505' && studentCode && attempt < 2)
      continue

    if (insertError && isMissingStudentCodeColumn(insertError)) {
      const retryNoCode = await supabase
        .from('students')
        .insert({
          full_name: payload.full_name,
          contact: payload.contact || null,
          active: true,
          app_user_id: payload.app_user_id,
          class_id: payload.class_id ?? null,
        })
        .select('id, full_name, contact, active, app_user_id, class_id')
        .single()

      if (retryNoCode.error)
        throw createError({ statusCode: 500, message: retryNoCode.error.message })

      return retryNoCode.data
    }

    if (insertError)
      throw createError({ statusCode: 500, message: insertError.message })

    return insertedStudent
  }

  throw createError({ statusCode: 500, message: 'Failed to generate unique student code' })
}

export async function ensureStudentRecordForUser(
  supabase: SupabaseClient,
  appUserId: string,
  opts: { reactivate?: boolean } = {},
): Promise<Record<string, unknown>> {
  let { data: existing, error: existingError } = await supabase
    .from('students')
    .select('id, full_name, contact, active, app_user_id, class_id, student_code')
    .eq('app_user_id', appUserId)
    .limit(1)
    .maybeSingle()

  if (existingError && (isMissingClassesSchemaError(existingError) || isMissingStudentCodeColumn(existingError))) {
    const fallbackRes = await supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id')
      .eq('app_user_id', appUserId)
      .limit(1)
      .maybeSingle()
    existing = fallbackRes.data
      ? { ...fallbackRes.data, class_id: null, student_code: null }
      : null
    existingError = fallbackRes.error
  }

  if (existingError)
    throw createError({ statusCode: 500, message: existingError.message })

  if (existing) {
    if (existing.active === false && opts.reactivate === true) {
      const { error: reactivateError } = await supabase
        .from('students')
        .update({ active: true })
        .eq('id', existing.id)
      if (reactivateError)
        throw createError({ statusCode: 500, message: reactivateError.message })
      return { ...existing, active: true }
    }
    return existing
  }

  const { data: appUser, error: userError } = await supabase
    .from('app_users')
    .select('id, name, username, telegram_id')
    .eq('id', appUserId)
    .maybeSingle()

  if (userError)
    throw createError({ statusCode: 500, message: userError.message })
  if (!appUser)
    throw createError({ statusCode: 404, message: 'User not found' })

  const username = typeof appUser.username === 'string' && appUser.username.trim()
    ? appUser.username.trim()
    : null
  const displayName = typeof appUser.name === 'string' && appUser.name.trim()
    ? appUser.name.trim()
    : (username ? `@${username}` : `Student ${appUser.telegram_id}`)
  const contact = username ? `@${username}` : null

  return await insertStudentWithFallback(supabase, {
    full_name: displayName,
    contact,
    app_user_id: appUserId,
    class_id: null,
  })
}

async function assertNotLastApprovedAdmin(supabase: SupabaseClient, targetUserId: string) {
  const { data: target, error: targetErr } = await supabase
    .from('app_users')
    .select('id, role, status')
    .eq('id', targetUserId)
    .maybeSingle()

  if (targetErr)
    throw createError({ statusCode: 500, message: targetErr.message })
  if (!target)
    return

  if (target.role === 'admin' && target.status === 'approved') {
    const { count, data: adminRows, error: countErr } = await supabase
      .from('app_users')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin')
      .eq('status', 'approved')

    if (countErr)
      throw createError({ statusCode: 500, message: countErr.message })

    const remainingAdmins = count ?? (Array.isArray(adminRows) ? adminRows.length : 0)
    if (remainingAdmins <= 1) {
      throw createError({ statusCode: 400, message: 'Cannot remove or demote the last remaining admin.' })
    }
  }
}

async function cancelPendingClassRequestsForUser(supabase: SupabaseClient, targetUserId: string) {
  try {
    const { error } = await supabase
      .from('class_enrollment_requests')
      .update({
        status: 'cancelled',
        updated_at: new Date().toISOString(),
      })
      .eq('app_user_id', targetUserId)
      .eq('status', 'pending')

    if (error && !/class_enrollment_requests|does not exist|schema cache/i.test(error.message || '')) {
      throw createError({ statusCode: 500, message: error.message })
    }
  }
  catch (err: any) {
    if (err?.statusCode)
      throw err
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

  if (input.role === 'student' || (input.status !== undefined && input.status !== 'approved')) {
    await assertNotLastApprovedAdmin(supabase, targetUserId)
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
  let updatedUser: { id: string, role?: string | null, status?: string | null } | null = null

  if (Object.keys(updateFields).length > 0 && needsUnlink) {
    const [userUpdateRes, unlinkRes] = await Promise.all([
      supabase
        .from('app_users')
        .update(updateFields)
        .eq('id', targetUserId)
        .select('id, role, status')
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
    updatedUser = userUpdateRes.data
  }
  else {
    if (Object.keys(updateFields).length > 0) {
      const { data, error } = await supabase
        .from('app_users')
        .update(updateFields)
        .eq('id', targetUserId)
        .select('id, role, status')
        .maybeSingle()

      if (error)
        throw createError({ statusCode: 500, message: error.message })
      if (!data)
        throw createError({ statusCode: 404, message: 'User not found' })
      updatedUser = data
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
    createdStudent = await insertStudentWithFallback(supabase, {
      full_name: input.createStudent.full_name,
      contact: input.createStudent.contact || null,
      app_user_id: targetUserId,
      class_id: input.createStudent.class_id ?? null,
    })
    if (createdStudent?.id && input.createStudent.class_id) {
      await setStudentClasses(supabase, String(createdStudent.id), [input.createStudent.class_id])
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
  else if (
    input.studentId === undefined
    && updatedUser?.role === 'student'
    && updatedUser?.status === 'approved'
  ) {
    createdStudent = await ensureStudentRecordForUser(supabase, targetUserId, { reactivate: true })
  }

  if (input.status === 'rejected') {
    const { error: deactivateErr } = await supabase
      .from('students')
      .update({ active: false })
      .eq('app_user_id', targetUserId)

    if (deactivateErr)
      throw createError({ statusCode: 500, message: deactivateErr.message })

    await cancelPendingClassRequestsForUser(supabase, targetUserId)
  }
  else if (updatedUser?.role === 'admin') {
    await cancelPendingClassRequestsForUser(supabase, targetUserId)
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

  await assertNotLastApprovedAdmin(supabase, targetUserId)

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

      try {
        await supabase.from('student_classes').delete().in('student_id', studentIds)
      }
      catch {
        // Best-effort cleanup when 0013 migration is not applied
      }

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

  try {
    const folderClearRes = await supabase
      .from('document_folders')
      .update({ created_by: null })
      .eq('created_by', targetUserId)
    if (
      folderClearRes.error
      && !['42P01', 'PGRST205', '42703', 'PGRST204'].includes(folderClearRes.error.code || '')
      && !/document_folders|does not exist|schema cache|could not find the table/i.test(folderClearRes.error.message || '')
    ) {
      throw createError({ statusCode: 500, message: folderClearRes.error.message })
    }
  }
  catch (err: any) {
    if (err?.statusCode)
      throw err
  }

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
