import type { CreateClassInput, UpdateClassInput } from '#shared/schemas/classes'
import type { ClassDTO, ClassSummaryDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import { fetchStudentClassIdsMap } from './studentClasses.service'

interface ClassRow {
  id: string
  subject: string
  grade?: string | null
  group_name?: string | null
  teacher_name: string
  schedule_time: string
  price: number | string
  currency: string
  description: string | null
  active: boolean
  created_at: string
  updated_at: string
}

const MIGRATION_HINT = 'Classes table is not set up yet. Please run supabase/migrations/0004_classes.sql in Supabase SQL Editor first.'
const GRADE_MIGRATION_HINT = 'Class grade requires running supabase/migrations/0005_class_grade_and_student_class.sql in Supabase SQL Editor first.'
const GROUP_MIGRATION_HINT = 'Class group name requires running supabase/migrations/0010_class_group_and_document_grade_year.sql in Supabase SQL Editor first.'

export function isMissingClassesSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function normalizeClassRow(row: ClassRow, documentCount = 0, studentCount = 0): ClassDTO {
  const numericPrice = Number(row.price)
  return {
    id: row.id,
    subject: row.subject,
    grade: row.grade ?? null,
    group_name: row.group_name ?? null,
    teacher_name: row.teacher_name,
    schedule_time: row.schedule_time,
    price: Number.isFinite(numericPrice) ? numericPrice : 0,
    currency: row.currency || 'USD',
    description: row.description ?? null,
    active: Boolean(row.active),
    documentCount,
    studentCount,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function listClassSummariesMap(supabase: SupabaseClient): Promise<Map<string, ClassSummaryDTO>> {
  const primary = await supabase
    .from('classes')
    .select('id, subject, grade, group_name, teacher_name, schedule_time, price, currency')

  let rows: Array<Record<string, any>>
  if (isMissingClassesSchemaError(primary.error)) {
    const withGrade = await supabase
      .from('classes')
      .select('id, subject, grade, teacher_name, schedule_time, price, currency')

    if (!withGrade.error) {
      rows = withGrade.data ?? []
    }
    else if (isMissingClassesSchemaError(withGrade.error)) {
      const fallback = await supabase
        .from('classes')
        .select('id, subject, teacher_name, schedule_time, price, currency')

      if (fallback.error) {
        if (isMissingClassesSchemaError(fallback.error))
          return new Map()
        throw createError({ statusCode: 500, message: fallback.error.message })
      }
      rows = fallback.data ?? []
    }
    else {
      throw createError({ statusCode: 500, message: withGrade.error.message })
    }
  }
  else {
    if (primary.error) {
      throw createError({ statusCode: 500, message: primary.error.message })
    }
    rows = primary.data ?? []
  }

  const map = new Map<string, ClassSummaryDTO>()
  for (const row of rows) {
    const price = Number(row.price)
    map.set(row.id, {
      id: row.id,
      subject: row.subject,
      grade: (row.grade as string | null | undefined) ?? null,
      group_name: (row.group_name as string | null | undefined) ?? null,
      teacher_name: row.teacher_name,
      schedule_time: row.schedule_time,
      price: Number.isFinite(price) ? price : 0,
      currency: row.currency || 'USD',
    })
  }
  return map
}

export async function listClasses(
  supabase: SupabaseClient,
  opts: { activeOnly?: boolean, q?: string, allowedClassIds?: string[] | null, hideStudentCounts?: boolean } = {},
): Promise<ClassDTO[]> {
  let classesQuery = supabase
    .from('classes')
    .select('id, subject, grade, group_name, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
    .order('active', { ascending: false })
    .order('created_at', { ascending: false })

  if (opts.activeOnly)
    classesQuery = classesQuery.eq('active', true)

  const docsPromise = supabase
    .from('documents')
    .select('id, class_id, grade')
    .then(async (res) => {
      if (isMissingClassesSchemaError(res.error)) {
        return supabase.from('documents').select('id, class_id')
      }
      return res
    })

  const [primaryClassesRes, docsRes, studentsRes] = await Promise.all([
    classesQuery,
    docsPromise,
    opts.hideStudentCounts
      ? Promise.resolve({ data: [], error: null })
      : supabase.from('students').select('id, class_id').eq('active', true),
  ])

  let rawClasses: ClassRow[]
  if (isMissingClassesSchemaError(primaryClassesRes.error)) {
    let withGradeQuery = supabase
      .from('classes')
      .select('id, subject, grade, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
      .order('active', { ascending: false })
      .order('created_at', { ascending: false })

    if (opts.activeOnly)
      withGradeQuery = withGradeQuery.eq('active', true)

    const withGradeRes = await withGradeQuery
    if (!withGradeRes.error) {
      rawClasses = (withGradeRes.data ?? []) as ClassRow[]
    }
    else if (isMissingClassesSchemaError(withGradeRes.error)) {
      let fallbackQuery = supabase
        .from('classes')
        .select('id, subject, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
        .order('active', { ascending: false })
        .order('created_at', { ascending: false })

      if (opts.activeOnly)
        fallbackQuery = fallbackQuery.eq('active', true)

      const fallbackClassesRes = await fallbackQuery
      if (fallbackClassesRes.error) {
        if (isMissingClassesSchemaError(fallbackClassesRes.error))
          return []
        throw createError({ statusCode: 500, message: fallbackClassesRes.error.message })
      }
      rawClasses = (fallbackClassesRes.data ?? []) as ClassRow[]
    }
    else {
      throw createError({ statusCode: 500, message: withGradeRes.error.message })
    }
  }
  else {
    if (primaryClassesRes.error)
      throw createError({ statusCode: 500, message: primaryClassesRes.error.message })
    rawClasses = (primaryClassesRes.data ?? []) as ClassRow[]
  }

  const classDocCounts = new Map<string, number>()
  const gradeSharedDocCounts = new Map<string, number>()
  if (!docsRes.error) {
    for (const doc of docsRes.data ?? []) {
      const typed = doc as { class_id?: string | null, grade?: string | null }
      if (typed.class_id) {
        classDocCounts.set(typed.class_id, (classDocCounts.get(typed.class_id) ?? 0) + 1)
      }
      else if (typed.grade) {
        gradeSharedDocCounts.set(typed.grade, (gradeSharedDocCounts.get(typed.grade) ?? 0) + 1)
      }
    }
  }
  else if (!isMissingClassesSchemaError(docsRes.error)) {
    throw createError({ statusCode: 500, message: docsRes.error.message })
  }

  const studentCounts = new Map<string, number>()
  if (!opts.hideStudentCounts) {
    if (!studentsRes.error) {
      const activeStudents = (studentsRes.data ?? []) as Array<{ id: string, class_id?: string | null }>
      const studentClassMap = await fetchStudentClassIdsMap(supabase, activeStudents)
      for (const [_, cids] of studentClassMap.entries()) {
        for (const cid of cids) {
          studentCounts.set(cid, (studentCounts.get(cid) ?? 0) + 1)
        }
      }
    }
    else if (!isMissingClassesSchemaError(studentsRes.error)) {
      throw createError({ statusCode: 500, message: studentsRes.error.message })
    }
  }

  let items = rawClasses.map((row) => {
    const classDocs = classDocCounts.get(row.id) ?? 0
    const gradeSharedDocs = row.grade ? (gradeSharedDocCounts.get(row.grade) ?? 0) : 0
    return normalizeClassRow(row, classDocs + gradeSharedDocs, studentCounts.get(row.id) ?? 0)
  })

  if (opts.allowedClassIds !== undefined && opts.allowedClassIds !== null) {
    const allowed = new Set(opts.allowedClassIds)
    items = items.filter(c => allowed.has(c.id))
  }

  const q = String(opts.q || '').trim().toLowerCase()
  if (q) {
    items = items.filter(c =>
      c.subject.toLowerCase().includes(q)
      || (c.grade || '').toLowerCase().includes(q)
      || (c.group_name || '').toLowerCase().includes(q)
      || c.teacher_name.toLowerCase().includes(q)
      || c.schedule_time.toLowerCase().includes(q)
      || (c.description || '').toLowerCase().includes(q),
    )
  }

  return items
}

export async function createClass(supabase: SupabaseClient, input: CreateClassInput): Promise<ClassDTO> {
  const { data, error } = await supabase
    .from('classes')
    .insert({
      subject: input.subject,
      grade: input.grade,
      group_name: input.group_name || null,
      teacher_name: input.teacher_name,
      schedule_time: input.schedule_time,
      price: input.price,
      currency: input.currency || 'USD',
      description: input.description || null,
      active: input.active ?? true,
    })
    .select('id, subject, grade, group_name, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
    .single()

  if (isMissingClassesSchemaError(error)) {
    if (input.group_name) {
      throw createError({ statusCode: 400, message: GROUP_MIGRATION_HINT })
    }

    const withGrade = await supabase
      .from('classes')
      .insert({
        subject: input.subject,
        grade: input.grade,
        teacher_name: input.teacher_name,
        schedule_time: input.schedule_time,
        price: input.price,
        currency: input.currency || 'USD',
        description: input.description || null,
        active: input.active ?? true,
      })
      .select('id, subject, grade, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
      .single()

    if (!withGrade.error) {
      return normalizeClassRow(withGrade.data as ClassRow, 0, 0)
    }

    if (isMissingClassesSchemaError(withGrade.error)) {
      if (input.grade) {
        throw createError({ statusCode: 400, message: GRADE_MIGRATION_HINT })
      }

      const fallback = await supabase
        .from('classes')
        .insert({
          subject: input.subject,
          teacher_name: input.teacher_name,
          schedule_time: input.schedule_time,
          price: input.price,
          currency: input.currency || 'USD',
          description: input.description || null,
          active: input.active ?? true,
        })
        .select('id, subject, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
        .single()

      if (fallback.error) {
        if (isMissingClassesSchemaError(fallback.error)) {
          throw createError({ statusCode: 400, message: MIGRATION_HINT })
        }
        throw createError({ statusCode: 500, message: fallback.error.message })
      }

      return normalizeClassRow(fallback.data as ClassRow, 0, 0)
    }

    throw createError({ statusCode: 500, message: withGrade.error.message })
  }

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return normalizeClassRow(data as ClassRow, 0, 0)
}

export async function updateClass(
  supabase: SupabaseClient,
  id: string,
  input: UpdateClassInput,
): Promise<ClassDTO> {
  const updateFields: Record<string, unknown> = {}
  if (input.subject !== undefined)
    updateFields.subject = input.subject
  if (input.grade !== undefined)
    updateFields.grade = input.grade || null
  if (input.group_name !== undefined)
    updateFields.group_name = input.group_name || null
  if (input.teacher_name !== undefined)
    updateFields.teacher_name = input.teacher_name
  if (input.schedule_time !== undefined)
    updateFields.schedule_time = input.schedule_time
  if (input.price !== undefined)
    updateFields.price = input.price
  if (input.currency !== undefined)
    updateFields.currency = input.currency
  if (input.description !== undefined)
    updateFields.description = input.description || null
  if (input.active !== undefined)
    updateFields.active = input.active

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  updateFields.updated_at = new Date().toISOString()

  const { data, error } = await supabase
    .from('classes')
    .update(updateFields)
    .eq('id', id)
    .select('id, subject, grade, group_name, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
    .maybeSingle()

  let resolvedRow: ClassRow | null = null
  if (isMissingClassesSchemaError(error)) {
    if (input.group_name !== undefined && input.group_name !== null && input.group_name !== '') {
      throw createError({ statusCode: 400, message: GROUP_MIGRATION_HINT })
    }

    const withoutGroupFields = { ...updateFields }
    delete withoutGroupFields.group_name

    const withGrade = await supabase
      .from('classes')
      .update(withoutGroupFields)
      .eq('id', id)
      .select('id, subject, grade, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
      .maybeSingle()

    if (!withGrade.error) {
      resolvedRow = withGrade.data as ClassRow | null
    }
    else if (isMissingClassesSchemaError(withGrade.error)) {
      if (input.grade !== undefined && input.grade !== null) {
        throw createError({ statusCode: 400, message: GRADE_MIGRATION_HINT })
      }

      const fallbackFields = { ...withoutGroupFields }
      delete fallbackFields.grade

      const fallback = await supabase
        .from('classes')
        .update(fallbackFields)
        .eq('id', id)
        .select('id, subject, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
        .maybeSingle()

      if (fallback.error) {
        if (isMissingClassesSchemaError(fallback.error)) {
          throw createError({ statusCode: 400, message: MIGRATION_HINT })
        }
        throw createError({ statusCode: 500, message: fallback.error.message })
      }
      resolvedRow = fallback.data as ClassRow | null
    }
    else {
      throw createError({ statusCode: 500, message: withGrade.error.message })
    }
  }
  else {
    if (error) {
      throw createError({ statusCode: 500, message: error.message })
    }
    resolvedRow = data as ClassRow | null
  }

  if (!resolvedRow) {
    throw createError({ statusCode: 404, message: 'Class not found' })
  }

  const [classDocsRes, sharedGradeDocsRes, stuRes] = await Promise.all([
    supabase
      .from('documents')
      .select('id', { count: 'exact', head: true })
      .eq('class_id', id),
    resolvedRow.grade
      ? supabase
          .from('documents')
          .select('id', { count: 'exact', head: true })
          .eq('grade', resolvedRow.grade)
      : Promise.resolve({ count: 0, error: null }),
    supabase
      .from('students')
      .select('id, class_id')
      .eq('active', true),
  ])

  let docCount = !classDocsRes.error ? (classDocsRes.count ?? 0) : 0
  if (resolvedRow.grade && !sharedGradeDocsRes.error) {
    // Also check grade-shared docs (where class_id is null) without double-counting class_id docs
    const { data: gradeDocs, error: gradeDocsErr } = await supabase
      .from('documents')
      .select('id, class_id')
      .eq('grade', resolvedRow.grade)
    if (!gradeDocsErr) {
      const sharedOnly = (gradeDocs ?? []).filter(d => !(d as { class_id?: string | null }).class_id).length
      docCount += sharedOnly
    }
  }

  let stuCount = 0
  if (!stuRes.error) {
    const activeStudents = (stuRes.data ?? []) as Array<{ id: string, class_id?: string | null }>
    const studentClassMap = await fetchStudentClassIdsMap(supabase, activeStudents)
    for (const cids of studentClassMap.values()) {
      if (cids.includes(id))
        stuCount++
    }
  }
  return normalizeClassRow(resolvedRow, docCount, stuCount)
}

export async function deleteClass(supabase: SupabaseClient, id: string) {
  let affectedStudentIds: string[] = []
  try {
    const { data: primaryStudents } = await supabase
      .from('students')
      .select('id')
      .eq('class_id', id)
    affectedStudentIds = ((primaryStudents ?? []) as Array<{ id?: string }>)
      .map(s => s.id)
      .filter((sid): sid is string => Boolean(sid))
  }
  catch {
    affectedStudentIds = []
  }

  const { error } = await supabase
    .from('classes')
    .delete()
    .eq('id', id)

  if (error) {
    if (isMissingClassesSchemaError(error)) {
      throw createError({ statusCode: 400, message: MIGRATION_HINT })
    }
    throw createError({ statusCode: 500, message: error.message })
  }

  if (affectedStudentIds.length > 0) {
    try {
      const { data: remainingLinks, error: linksErr } = await supabase
        .from('student_classes')
        .select('student_id, class_id')
        .in('student_id', affectedStudentIds)
        .order('enrolled_at', { ascending: true })

      if (!linksErr && remainingLinks && remainingLinks.length > 0) {
        const nextPrimaryByStudent = new Map<string, string>()
        for (const row of remainingLinks as Array<{ student_id?: string, class_id?: string }>) {
          if (row.student_id && row.class_id && row.class_id !== id && !nextPrimaryByStudent.has(row.student_id)) {
            nextPrimaryByStudent.set(row.student_id, row.class_id)
          }
        }
        await Promise.all(
          [...nextPrimaryByStudent.entries()].map(([stuId, nextClassId]) =>
            supabase.from('students').update({ class_id: nextClassId }).eq('id', stuId),
          ),
        )
      }
    }
    catch {
      // Best-effort promotion when student_classes is absent
    }
  }

  return { ok: true }
}
