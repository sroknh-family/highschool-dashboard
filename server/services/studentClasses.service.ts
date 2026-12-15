import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

const STUDENT_CLASSES_MIGRATION_HINT = 'Enrolling a student in multiple classes requires running supabase/migrations/0013_student_classes.sql in Supabase SQL Editor first.'
const CLASS_MIGRATION_HINT = 'Assigning a class requires running supabase/migrations/0005_class_grade_and_student_class.sql in Supabase SQL Editor first.'

export function isMissingStudentClassesTableError(err: { code?: string, message?: string } | null | undefined): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || /student_classes|does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function isMissingClassIdColumnError(err: { code?: string, message?: string } | null | undefined): boolean {
  if (!err)
    return false
  return (err.code === '42703' || err.code === 'PGRST204' || /class_id|does not exist|schema cache/i.test(err.message || ''))
    && /class_id/i.test(err.message || '')
}

export async function fetchStudentClassIdsMap(
  supabase: SupabaseClient,
  fallbackStudents?: Array<{ id: string, class_id?: string | null }>,
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()

  if (fallbackStudents) {
    for (const st of fallbackStudents) {
      result.set(st.id, st.class_id ? [st.class_id] : [])
    }
    if (fallbackStudents.length === 0)
      return result
  }

  try {
    let query = supabase
      .from('student_classes')
      .select('student_id, class_id')
      .order('enrolled_at', { ascending: true })

    if (fallbackStudents && fallbackStudents.length > 0 && fallbackStudents.length <= 500) {
      query = query.in('student_id', fallbackStudents.map(s => s.id))
    }

    const { data, error } = await query
    if (error) {
      return result
    }

    const joinMap = new Map<string, string[]>()
    for (const row of (data ?? []) as Array<{ student_id?: string, class_id?: string }>) {
      if (!row.student_id || !row.class_id)
        continue
      const list = joinMap.get(row.student_id) ?? []
      if (!list.includes(row.class_id))
        list.push(row.class_id)
      joinMap.set(row.student_id, list)
    }

    for (const [stuId, joinIds] of joinMap.entries()) {
      const merged = [...joinIds]
      for (const fallbackId of result.get(stuId) ?? []) {
        if (!merged.includes(fallbackId))
          merged.push(fallbackId)
      }
      result.set(stuId, merged)
    }

    return result
  }
  catch {
    return result
  }
}

export async function getStudentClassIdsForStudent(
  supabase: SupabaseClient,
  studentId: string,
): Promise<string[]> {
  let row: { id: string, class_id?: string | null } | null = null
  const primary = await supabase
    .from('students')
    .select('id, class_id')
    .eq('id', studentId)
    .maybeSingle()

  if (!primary.error) {
    row = primary.data
  }
  else if (isMissingClassIdColumnError(primary.error)) {
    const fb = await supabase
      .from('students')
      .select('id')
      .eq('id', studentId)
      .maybeSingle()
    if (fb.error)
      throw createError({ statusCode: 500, message: fb.error.message })
    row = fb.data ? { id: fb.data.id, class_id: null } : null
  }
  else {
    throw createError({ statusCode: 500, message: primary.error.message })
  }

  if (!row)
    throw createError({ statusCode: 404, message: 'Student not found' })

  const map = await fetchStudentClassIdsMap(supabase, [row])
  return map.get(studentId) ?? []
}

export async function setStudentClasses(
  supabase: SupabaseClient,
  studentId: string,
  rawClassIds: string[],
): Promise<string[]> {
  const classIds = [...new Set(rawClassIds.filter(Boolean))]
  const primaryClassId = classIds[0] ?? null

  const { data: stuCheck, error: stuUpdateErr } = await supabase
    .from('students')
    .update({ class_id: primaryClassId })
    .eq('id', studentId)
    .select('id')
    .maybeSingle()

  if (stuUpdateErr) {
    if (isMissingClassIdColumnError(stuUpdateErr)) {
      if (classIds.length > 0)
        throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })
    }
    else {
      throw createError({ statusCode: 500, message: stuUpdateErr.message })
    }
  }
  else if (!stuCheck) {
    throw createError({ statusCode: 404, message: 'Student not found' })
  }

  try {
    const { data: existingRows, error: fetchErr } = await supabase
      .from('student_classes')
      .select('class_id')
      .eq('student_id', studentId)

    if (fetchErr) {
      if (isMissingStudentClassesTableError(fetchErr)) {
        if (classIds.length > 1)
          throw createError({ statusCode: 400, message: STUDENT_CLASSES_MIGRATION_HINT })
        return classIds
      }
      throw createError({ statusCode: 500, message: fetchErr.message })
    }

    const existingIds = new Set(
      ((existingRows ?? []) as Array<{ class_id: string }>).map(r => r.class_id),
    )
    const targetSet = new Set(classIds)

    const toRemove = [...existingIds].filter(id => !targetSet.has(id))
    const toAdd = classIds.filter(id => !existingIds.has(id))

    if (toRemove.length > 0) {
      const { error: delErr } = await supabase
        .from('student_classes')
        .delete()
        .eq('student_id', studentId)
        .in('class_id', toRemove)
      if (delErr && !isMissingStudentClassesTableError(delErr))
        throw createError({ statusCode: 500, message: delErr.message })
    }

    if (toAdd.length > 0) {
      const { error: insErr } = await supabase
        .from('student_classes')
        .insert(
          toAdd.map(classId => ({ student_id: studentId, class_id: classId })),
        )
      if (insErr) {
        if (isMissingStudentClassesTableError(insErr)) {
          if (classIds.length > 1)
            throw createError({ statusCode: 400, message: STUDENT_CLASSES_MIGRATION_HINT })
          return classIds
        }
        if (insErr.code === '23503') {
          throw createError({ statusCode: 400, message: 'One or more selected classes no longer exist.' })
        }
        if (insErr.code !== '23505') {
          throw createError({ statusCode: 500, message: insErr.message })
        }
      }
    }

    return classIds
  }
  catch (err: any) {
    if (err?.statusCode)
      throw err
    if (classIds.length > 1)
      throw createError({ statusCode: 400, message: STUDENT_CLASSES_MIGRATION_HINT })
    return classIds
  }
}

export async function addStudentToClass(
  supabase: SupabaseClient,
  studentId: string,
  classId: string,
): Promise<string[]> {
  const current = await getStudentClassIdsForStudent(supabase, studentId)
  if (current.includes(classId))
    return current
  return await setStudentClasses(supabase, studentId, [...current, classId])
}

export async function removeStudentFromClass(
  supabase: SupabaseClient,
  studentId: string,
  classId: string,
): Promise<string[]> {
  const current = await getStudentClassIdsForStudent(supabase, studentId)
  return await setStudentClasses(supabase, studentId, current.filter(id => id !== classId))
}
