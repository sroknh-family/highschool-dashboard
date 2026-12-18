import type { CreateClassRequestInput, ReviewClassRequestInput } from '#shared/schemas/classRequests'
import type { ClassEnrollmentRequestDTO, ClassEnrollmentRequestStatus, ClassSummaryDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import { ensureStudentRecordForUser } from './approvals.service'
import { listClassSummariesMap } from './classes.service'
import { addStudentToClass, fetchStudentClassIdsMap } from './studentClasses.service'

const CLASS_REQUESTS_MIGRATION_HINT = 'Class enrollment requests require running supabase/migrations/0012_class_enrollment_requests.sql in Supabase SQL Editor first.'

interface RawClassRequestRow {
  id: string
  app_user_id: string
  student_id: string | null
  class_id: string
  status: ClassEnrollmentRequestStatus
  note: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export function isMissingClassRequestsTableError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || /class_enrollment_requests|does not exist|schema cache/i.test(err.message || '')
}

function isMissingStudentCodeColumn(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /student_code/i.test(err.message || '')
}

async function enrichClassRequestRows(
  supabase: SupabaseClient,
  rows: RawClassRequestRow[],
): Promise<ClassEnrollmentRequestDTO[]> {
  if (rows.length === 0)
    return []

  const userIds = [...new Set(rows.map(r => r.app_user_id))]
  const studentIds = [...new Set(rows.map(r => r.student_id).filter((v): v is string => Boolean(v)))]

  const [classMap, usersRes, studentsByUserRes, studentsByIdRes] = await Promise.all([
    listClassSummariesMap(supabase),
    supabase
      .from('app_users')
      .select('id, name, username')
      .in('id', userIds),
    supabase
      .from('students')
      .select('id, app_user_id, full_name, student_code, class_id')
      .in('app_user_id', userIds),
    studentIds.length > 0
      ? supabase
          .from('students')
          .select('id, app_user_id, full_name, student_code, class_id')
          .in('id', studentIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  let studentRows = [
    ...((studentsByUserRes.data ?? []) as Array<{ id: string, app_user_id: string | null, full_name: string, student_code?: string | null, class_id?: string | null }>),
    ...((studentsByIdRes.data ?? []) as Array<{ id: string, app_user_id: string | null, full_name: string, student_code?: string | null, class_id?: string | null }>),
  ]

  if (isMissingStudentCodeColumn(studentsByUserRes.error) || isMissingStudentCodeColumn(studentsByIdRes.error)) {
    const [fallbackUserStudents, fallbackIdStudents] = await Promise.all([
      supabase
        .from('students')
        .select('id, app_user_id, full_name')
        .in('app_user_id', userIds),
      studentIds.length > 0
        ? supabase
            .from('students')
            .select('id, app_user_id, full_name')
            .in('id', studentIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    studentRows = [
      ...((fallbackUserStudents.data ?? []) as Array<{ id: string, app_user_id: string | null, full_name: string }>),
      ...((fallbackIdStudents.data ?? []) as Array<{ id: string, app_user_id: string | null, full_name: string }>),
    ]
  }

  const userMap = new Map(
    (usersRes.data ?? []).map(u => [u.id as string, u as { id: string, name: string | null, username: string | null }]),
  )
  const studentById = new Map<string, { id: string, full_name: string, student_code?: string | null, class_id?: string | null }>()
  const studentByUserId = new Map<string, { id: string, full_name: string, student_code?: string | null, class_id?: string | null }>()

  for (const s of studentRows) {
    studentById.set(s.id, s)
    if (s.app_user_id)
      studentByUserId.set(s.app_user_id, s)
  }

  const studentClassMap = await fetchStudentClassIdsMap(
    supabase,
    studentRows.map(s => ({ id: s.id, class_id: s.class_id ?? null })),
  )

  return rows.map((row) => {
    const u = userMap.get(row.app_user_id)
    const s = (row.student_id ? studentById.get(row.student_id) : undefined) ?? studentByUserId.get(row.app_user_id)
    const currentClassIds = s ? (studentClassMap.get(s.id) ?? (s.class_id ? [s.class_id] : [])) : []
    const currentClasses = currentClassIds
      .map(cid => classMap.get(cid))
      .filter((c): c is ClassSummaryDTO => Boolean(c))
    return {
      ...row,
      classInfo: classMap.get(row.class_id) ?? null,
      currentClassInfo: currentClasses[0] ?? null,
      currentClasses,
      studentName: s?.full_name ?? u?.name ?? null,
      studentCode: s?.student_code ?? null,
      telegramUsername: u?.username ?? null,
      telegramName: u?.name ?? null,
    }
  })
}

export async function listClassEnrollmentRequests(
  supabase: SupabaseClient,
  opts: {
    appUserId?: string
    status?: ClassEnrollmentRequestStatus | 'all'
  } = {},
): Promise<ClassEnrollmentRequestDTO[]> {
  let query = supabase
    .from('class_enrollment_requests')
    .select('id, app_user_id, student_id, class_id, status, note, reviewed_by, reviewed_at, created_at, updated_at')
    .order('created_at', { ascending: false })

  if (opts.appUserId)
    query = query.eq('app_user_id', opts.appUserId)

  if (opts.status && opts.status !== 'all')
    query = query.eq('status', opts.status)

  const { data, error } = await query

  if (error) {
    if (isMissingClassRequestsTableError(error))
      return []
    throw createError({ statusCode: 500, message: error.message })
  }

  return await enrichClassRequestRows(supabase, (data ?? []) as RawClassRequestRow[])
}

export async function createClassEnrollmentRequest(
  supabase: SupabaseClient,
  appUserId: string,
  input: CreateClassRequestInput,
): Promise<ClassEnrollmentRequestDTO> {
  const [student, classRes, existingPendingRes] = await Promise.all([
    ensureStudentRecordForUser(supabase, appUserId),
    supabase
      .from('classes')
      .select('id, active')
      .eq('id', input.class_id)
      .maybeSingle(),
    supabase
      .from('class_enrollment_requests')
      .select('id')
      .eq('app_user_id', appUserId)
      .eq('class_id', input.class_id)
      .eq('status', 'pending')
      .maybeSingle(),
  ])

  if (student.active === false)
    throw createError({ statusCode: 403, message: 'Your student account is currently inactive. Please contact your teacher.' })

  if (classRes.error)
    throw createError({ statusCode: 500, message: classRes.error.message })
  if (!classRes.data)
    throw createError({ statusCode: 404, message: 'Class not found' })
  if (classRes.data.active === false)
    throw createError({ statusCode: 400, message: 'This class is inactive and not accepting applications.' })

  const enrolledMap = await fetchStudentClassIdsMap(supabase, [{
    id: String(student.id),
    class_id: (student.class_id as string | null | undefined) ?? null,
  }])
  const enrolledClassIds = enrolledMap.get(String(student.id)) ?? []
  if (enrolledClassIds.includes(input.class_id))
    throw createError({ statusCode: 400, message: 'You are already enrolled in this class.' })

  if (existingPendingRes.error) {
    if (isMissingClassRequestsTableError(existingPendingRes.error))
      throw createError({ statusCode: 400, message: CLASS_REQUESTS_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: existingPendingRes.error.message })
  }

  if (existingPendingRes.data)
    throw createError({ statusCode: 409, message: 'You already have a pending application for this class.' })

  const { data: inserted, error: insertError } = await supabase
    .from('class_enrollment_requests')
    .insert({
      app_user_id: appUserId,
      student_id: String(student.id),
      class_id: input.class_id,
      status: 'pending',
      note: input.note?.trim() || null,
    })
    .select('id, app_user_id, student_id, class_id, status, note, reviewed_by, reviewed_at, created_at, updated_at')
    .single()

  if (insertError) {
    if (insertError.code === '23505')
      throw createError({ statusCode: 409, message: 'You already have a pending application for this class.' })
    if (isMissingClassRequestsTableError(insertError))
      throw createError({ statusCode: 400, message: CLASS_REQUESTS_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: insertError.message })
  }

  const enriched = await enrichClassRequestRows(supabase, [inserted as RawClassRequestRow])
  return enriched[0]!
}

export async function cancelClassEnrollmentRequest(
  supabase: SupabaseClient,
  appUserId: string,
  requestId: string,
): Promise<ClassEnrollmentRequestDTO> {
  const { data: existing, error: fetchError } = await supabase
    .from('class_enrollment_requests')
    .select('id, app_user_id, student_id, class_id, status, note, reviewed_by, reviewed_at, created_at, updated_at')
    .eq('id', requestId)
    .maybeSingle()

  if (fetchError) {
    if (isMissingClassRequestsTableError(fetchError))
      throw createError({ statusCode: 400, message: CLASS_REQUESTS_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: fetchError.message })
  }
  if (!existing)
    throw createError({ statusCode: 404, message: 'Class application not found' })
  if (existing.app_user_id !== appUserId)
    throw createError({ statusCode: 403, message: 'You can only cancel your own class application.' })
  if (existing.status !== 'pending')
    throw createError({ statusCode: 400, message: 'Only pending applications can be cancelled.' })

  const { data: updated, error: updateError } = await supabase
    .from('class_enrollment_requests')
    .update({
      status: 'cancelled',
      updated_at: new Date().toISOString(),
    })
    .eq('id', requestId)
    .select('id, app_user_id, student_id, class_id, status, note, reviewed_by, reviewed_at, created_at, updated_at')
    .single()

  if (updateError)
    throw createError({ statusCode: 500, message: updateError.message })

  const enriched = await enrichClassRequestRows(supabase, [updated as RawClassRequestRow])
  return enriched[0]!
}

export async function reviewClassEnrollmentRequest(
  supabase: SupabaseClient,
  adminUserId: string,
  requestId: string,
  input: ReviewClassRequestInput,
): Promise<ClassEnrollmentRequestDTO> {
  const { data: existing, error: fetchError } = await supabase
    .from('class_enrollment_requests')
    .select('id, app_user_id, student_id, class_id, status, note, reviewed_by, reviewed_at, created_at, updated_at')
    .eq('id', requestId)
    .maybeSingle()

  if (fetchError) {
    if (isMissingClassRequestsTableError(fetchError))
      throw createError({ statusCode: 400, message: CLASS_REQUESTS_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: fetchError.message })
  }
  if (!existing)
    throw createError({ statusCode: 404, message: 'Class application not found' })
  if (existing.status !== 'pending')
    throw createError({ statusCode: 400, message: 'This application has already been reviewed.' })

  const now = new Date().toISOString()
  let studentId = existing.student_id as string | null

  if (input.status === 'approved') {
    const { data: cls, error: classError } = await supabase
      .from('classes')
      .select('id, active')
      .eq('id', existing.class_id)
      .maybeSingle()

    if (classError)
      throw createError({ statusCode: 500, message: classError.message })
    if (!cls)
      throw createError({ statusCode: 404, message: 'Target class no longer exists' })
    if (cls.active === false) {
      throw createError({
        statusCode: 400,
        message: 'Cannot approve enrollment into an archived class. Activate the class first or reject this application.',
      })
    }
  }

  const { data: claimed, error: claimError } = await supabase
    .from('class_enrollment_requests')
    .update({
      status: input.status,
      reviewed_by: adminUserId,
      reviewed_at: now,
      updated_at: now,
    })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('id, app_user_id, student_id, class_id, status, note, reviewed_by, reviewed_at, created_at, updated_at')
    .maybeSingle()

  if (claimError)
    throw createError({ statusCode: 500, message: claimError.message })
  if (!claimed)
    throw createError({ statusCode: 400, message: 'This application has already been reviewed.' })

  let finalRow = claimed as RawClassRequestRow

  if (input.status === 'approved') {
    try {
      const student = await ensureStudentRecordForUser(supabase, existing.app_user_id, { reactivate: true })
      studentId = String(student.id)

      await addStudentToClass(supabase, studentId, existing.class_id)

      const { error: activateError } = await supabase
        .from('students')
        .update({ active: true })
        .eq('id', studentId)

      if (activateError)
        throw createError({ statusCode: 500, message: activateError.message })

      if (studentId !== claimed.student_id) {
        const { data: updatedWithStu, error: stuLinkErr } = await supabase
          .from('class_enrollment_requests')
          .update({ student_id: studentId })
          .eq('id', requestId)
          .select('id, app_user_id, student_id, class_id, status, note, reviewed_by, reviewed_at, created_at, updated_at')
          .single()

        if (stuLinkErr)
          throw createError({ statusCode: 500, message: stuLinkErr.message })
        finalRow = updatedWithStu as RawClassRequestRow
      }
    }
    catch (err) {
      await supabase
        .from('class_enrollment_requests')
        .update({ status: 'pending', reviewed_by: null, reviewed_at: null })
        .eq('id', requestId)
      throw err
    }
  }

  const enriched = await enrichClassRequestRows(supabase, [finalRow])
  return enriched[0]!
}
