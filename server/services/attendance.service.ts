import type { SaveAttendanceInput } from '#shared/schemas/attendance'
import type {
  AttendanceCalendarDayDTO,
  AttendanceDayDTO,
  AttendanceEntryDTO,
  AttendanceReportDTO,
  AttendanceStatus,
  AttendanceStudentReportDTO,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { calculateAttendanceStats } from '#shared/utils/tuition'
import { createError } from 'h3'
import { isMissingClassesSchemaError, listClassSummariesMap } from './classes.service'

function isMissingAttendanceSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || err.code === '42P01'
    || err.code === 'PGRST205'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

interface ActiveStudentRow {
  id: string
  full_name: string
  student_code?: string | null
  class_id?: string | null
}

async function fetchActiveStudents(supabase: SupabaseClient, classId?: string | null): Promise<ActiveStudentRow[]> {
  let query = supabase
    .from('students')
    .select('id, full_name, student_code, class_id')
    .eq('active', true)
    .order('full_name', { ascending: true })

  if (classId && classId !== 'all') {
    query = query.eq('class_id', classId)
  }

  const res = await query
  if (!res.error)
    return (res.data ?? []) as ActiveStudentRow[]

  if (isMissingAttendanceSchemaError(res.error)) {
    let fallback = supabase
      .from('students')
      .select('id, full_name, class_id')
      .eq('active', true)
      .order('full_name', { ascending: true })

    if (classId && classId !== 'all') {
      fallback = fallback.eq('class_id', classId)
    }

    const fbRes = await fallback
    if (!fbRes.error)
      return (fbRes.data ?? []) as ActiveStudentRow[]

    if (isMissingClassesSchemaError(fbRes.error)) {
      const legacy = await supabase
        .from('students')
        .select('id, full_name')
        .eq('active', true)
        .order('full_name', { ascending: true })

      if (legacy.error)
        throw createError({ statusCode: 500, message: legacy.error.message })
      return (legacy.data ?? []) as ActiveStudentRow[]
    }

    throw createError({ statusCode: 500, message: fbRes.error.message })
  }

  throw createError({ statusCode: 500, message: res.error.message })
}

export async function getAttendanceByDate(
  supabase: SupabaseClient,
  date: string,
  classId?: string | null,
): Promise<AttendanceDayDTO> {
  const normalizedClassId = classId && classId !== 'all' ? classId : null
  const [students, classMap, sessionsRes] = await Promise.all([
    fetchActiveStudents(supabase, normalizedClassId),
    listClassSummariesMap(supabase),
    supabase.from('class_sessions').select('id, session_date, class_id').eq('session_date', date),
  ])

  let sessionIds: string[] = []
  if (sessionsRes.error) {
    if (isMissingAttendanceSchemaError(sessionsRes.error)) {
      const fallbackSession = await supabase
        .from('class_sessions')
        .select('id, session_date')
        .eq('session_date', date)
      if (!fallbackSession.error) {
        sessionIds = (fallbackSession.data ?? []).map(s => s.id)
      }
    }
    else {
      throw createError({ statusCode: 500, message: sessionsRes.error.message })
    }
  }
  else {
    sessionIds = (sessionsRes.data ?? []).map(s => s.id)
  }

  const attendanceByStudent = new Map<string, { status: AttendanceStatus, note: string }>()
  if (sessionIds.length > 0) {
    const attPrimary = await supabase
      .from('attendance')
      .select('student_id, status, note')
      .in('session_id', sessionIds)

    let attRows: Array<Record<string, any>> = []
    if (attPrimary.error && isMissingAttendanceSchemaError(attPrimary.error)) {
      const attFallback = await supabase
        .from('attendance')
        .select('student_id, status')
        .in('session_id', sessionIds)
      if (!attFallback.error)
        attRows = attFallback.data ?? []
    }
    else if (attPrimary.error) {
      throw createError({ statusCode: 500, message: attPrimary.error.message })
    }
    else {
      attRows = attPrimary.data ?? []
    }

    for (const row of attRows) {
      attendanceByStudent.set(row.student_id, {
        status: row.status as AttendanceStatus,
        note: row.note ?? '',
      })
    }
  }

  let present = 0
  let late = 0
  let absent = 0
  let unmarked = 0

  const entries: AttendanceEntryDTO[] = students.map((stu) => {
    const rec = attendanceByStudent.get(stu.id)
    const status = rec?.status ?? null
    if (status === 'present')
      present++
    else if (status === 'late')
      late++
    else if (status === 'absent')
      absent++
    else
      unmarked++

    const cid = stu.class_id ?? null
    return {
      studentId: stu.id,
      studentCode: stu.student_code ?? null,
      fullName: stu.full_name,
      classId: cid,
      classInfo: cid ? (classMap.get(cid) ?? null) : null,
      status,
      note: rec?.note ?? '',
    }
  })

  return {
    date,
    classId: normalizedClassId,
    summary: {
      present,
      late,
      absent,
      unmarked,
      total: entries.length,
    },
    entries,
  }
}

async function findOrCreateSession(
  supabase: SupabaseClient,
  date: string,
  classId: string | null,
): Promise<{ sessionId: string, legacyMode: boolean }> {
  // Try migrated multi-class session lookup first
  let lookupQuery = supabase
    .from('class_sessions')
    .select('id, class_id')
    .eq('session_date', date)

  if (classId)
    lookupQuery = lookupQuery.eq('class_id', classId)

  const primaryLookup = await lookupQuery
  if (!primaryLookup.error) {
    const matched = classId
      ? (primaryLookup.data ?? []).find(s => s.class_id === classId)
      : (primaryLookup.data ?? []).find(s => s.class_id === null || s.class_id === undefined)

    if (matched) {
      return { sessionId: matched.id, legacyMode: false }
    }

    const insertRes = await supabase
      .from('class_sessions')
      .insert({ session_date: date, class_id: classId })
      .select('id')
      .single()

    if (!insertRes.error && insertRes.data) {
      return { sessionId: insertRes.data.id, legacyMode: false }
    }

    if (insertRes.error && !isMissingAttendanceSchemaError(insertRes.error)) {
      // Unique constraint race or legacy single-date unique constraint fallback
      if (insertRes.error.code === '23505') {
        const retryLookup = await supabase
          .from('class_sessions')
          .select('id')
          .eq('session_date', date)
          .limit(1)
          .maybeSingle()
        if (retryLookup.data) {
          return { sessionId: retryLookup.data.id, legacyMode: true }
        }
      }
      throw createError({ statusCode: 500, message: insertRes.error.message })
    }
  }

  // Legacy single-session-per-date fallback (pre-0008 migration)
  const legacyLookup = await supabase
    .from('class_sessions')
    .select('id')
    .eq('session_date', date)
    .maybeSingle()

  if (legacyLookup.error)
    throw createError({ statusCode: 500, message: legacyLookup.error.message })

  if (legacyLookup.data)
    return { sessionId: legacyLookup.data.id, legacyMode: true }

  const legacyInsert = await supabase
    .from('class_sessions')
    .insert({ session_date: date })
    .select('id')
    .single()

  if (legacyInsert.error || !legacyInsert.data)
    throw createError({ statusCode: 500, message: legacyInsert.error?.message || 'Failed to create class session' })

  return { sessionId: legacyInsert.data.id, legacyMode: true }
}

export async function saveAttendance(
  supabase: SupabaseClient,
  input: SaveAttendanceInput,
  markedByUserId: string,
): Promise<AttendanceDayDTO> {
  const students = await fetchActiveStudents(supabase, input.classId ?? null)
  const studentClassMap = new Map(students.map(s => [s.id, s.class_id ?? null]))

  // Group records by each student's actual class_id so All-Classes and single-Class views stay consistent
  const grouped = new Map<string, Array<{ studentId: string, status: AttendanceStatus, note: string | null }>>()
  for (const rec of input.records) {
    const resolvedClassId = input.classId ?? studentClassMap.get(rec.studentId) ?? null
    const groupKey = resolvedClassId ?? '__none__'
    const list = grouped.get(groupKey) ?? []
    list.push({
      studentId: rec.studentId,
      status: rec.status,
      note: rec.note ?? null,
    })
    grouped.set(groupKey, list)
  }

  for (const [groupKey, groupRecords] of grouped.entries()) {
    const cid = groupKey === '__none__' ? null : groupKey
    const { sessionId, legacyMode } = await findOrCreateSession(supabase, input.date, cid)

    const payload = legacyMode
      ? groupRecords.map(r => ({
          session_id: sessionId,
          student_id: r.studentId,
          status: r.status,
        }))
      : groupRecords.map(r => ({
          session_id: sessionId,
          student_id: r.studentId,
          status: r.status,
          class_id: cid,
          attendance_date: input.date,
          note: r.note,
          marked_by: markedByUserId,
          updated_at: new Date().toISOString(),
        }))

    const upsertRes = await supabase
      .from('attendance')
      .upsert(payload, { onConflict: 'session_id,student_id' })

    if (upsertRes.error) {
      if (isMissingAttendanceSchemaError(upsertRes.error)) {
        const fallbackPayload = groupRecords.map(r => ({
          session_id: sessionId,
          student_id: r.studentId,
          status: r.status,
        }))
        const fbRes = await supabase
          .from('attendance')
          .upsert(fallbackPayload, { onConflict: 'session_id,student_id' })
        if (fbRes.error)
          throw createError({ statusCode: 500, message: fbRes.error.message })
      }
      else {
        throw createError({ statusCode: 500, message: upsertRes.error.message })
      }
    }
  }

  return getAttendanceByDate(supabase, input.date, input.classId ?? null)
}

export async function getAttendanceReport(
  supabase: SupabaseClient,
  month: string,
  classId?: string | null,
): Promise<AttendanceReportDTO> {
  const normalizedClassId = classId && classId !== 'all' ? classId : null
  const [yearStr, monthStr] = month.split('-')
  const year = Number(yearStr)
  const mon = Number(monthStr)
  const startDate = `${month}-01`
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  const endDate = `${month}-${String(lastDay).padStart(2, '0')}`

  const [students, classMap, sessionsRes] = await Promise.all([
    fetchActiveStudents(supabase, normalizedClassId),
    listClassSummariesMap(supabase),
    supabase
      .from('class_sessions')
      .select('id, session_date, class_id')
      .gte('session_date', startDate)
      .lte('session_date', endDate),
  ])

  let sessions: Array<{ id: string, session_date: string, class_id?: string | null }> = []
  if (sessionsRes.error) {
    if (isMissingAttendanceSchemaError(sessionsRes.error)) {
      const fb = await supabase
        .from('class_sessions')
        .select('id, session_date')
        .gte('session_date', startDate)
        .lte('session_date', endDate)
      if (!fb.error)
        sessions = fb.data ?? []
    }
    else {
      throw createError({ statusCode: 500, message: sessionsRes.error.message })
    }
  }
  else {
    sessions = sessionsRes.data ?? []
  }

  const sessionDateMap = new Map(sessions.map(s => [s.id, s.session_date]))
  const sessionIds = sessions.map(s => s.id)
  const allowedStudentIds = new Set(students.map(s => s.id))

  let attRows: Array<{ student_id: string, session_id: string, status: AttendanceStatus }> = []
  if (sessionIds.length > 0) {
    const attRes = await supabase
      .from('attendance')
      .select('student_id, session_id, status')
      .in('session_id', sessionIds)

    if (attRes.error) {
      if (!isMissingAttendanceSchemaError(attRes.error)) {
        throw createError({ statusCode: 500, message: attRes.error.message })
      }
    }
    else {
      attRows = (attRes.data ?? []) as Array<{ student_id: string, session_id: string, status: AttendanceStatus }>
    }
  }

  const filteredRows = attRows.filter(r => allowedStudentIds.has(r.student_id))

  const dayMap = new Map<string, { present: number, late: number, absent: number }>()
  const perStudentRecords = new Map<string, Array<{ status: AttendanceStatus }>>()

  for (const row of filteredRows) {
    const date = sessionDateMap.get(row.session_id)
    if (date) {
      const counts = dayMap.get(date) ?? { present: 0, late: 0, absent: 0 }
      if (row.status === 'present')
        counts.present++
      else if (row.status === 'late')
        counts.late++
      else if (row.status === 'absent')
        counts.absent++
      dayMap.set(date, counts)
    }

    const list = perStudentRecords.get(row.student_id) ?? []
    list.push({ status: row.status })
    perStudentRecords.set(row.student_id, list)
  }

  const calendarDays: AttendanceCalendarDayDTO[] = [...dayMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, counts]) => ({
      date,
      present: counts.present,
      late: counts.late,
      absent: counts.absent,
      total: counts.present + counts.late + counts.absent,
    }))

  const studentReports: AttendanceStudentReportDTO[] = students.map((stu) => {
    const stats = calculateAttendanceStats(perStudentRecords.get(stu.id) ?? [])
    const cid = stu.class_id ?? null
    return {
      studentId: stu.id,
      studentCode: stu.student_code ?? null,
      fullName: stu.full_name,
      classId: cid,
      classInfo: cid ? (classMap.get(cid) ?? null) : null,
      present: stats.present,
      late: stats.late,
      absent: stats.absent,
      totalDays: stats.total,
      rate: stats.rate,
    }
  })

  return {
    month,
    classId: normalizedClassId,
    calendarDays,
    students: studentReports,
  }
}
