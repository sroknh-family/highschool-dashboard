import type { CreateStudentInput, UpdateStudentInput } from '#shared/schemas/students'
import type { PaymentStatus, StudentDetailDTO, StudentDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import { deleteAppUser } from './approvals.service'
import { isMissingClassesSchemaError, listClassSummariesMap } from './classes.service'

const CLASS_MIGRATION_HINT = 'Assigning a class requires running supabase/migrations/0004_classes.sql in Supabase SQL Editor first.'

/**
 * Resolve active assigned class IDs for an authenticated Telegram account (`app_users.id`).
 * Used to scope student portal data (classes, documents, announcements) to their enrolled class(es).
 */
export async function getStudentClassIdsForUser(
  supabase: SupabaseClient,
  appUserId: string,
): Promise<string[]> {
  if (!appUserId)
    return []

  const { data, error } = await supabase
    .from('students')
    .select('class_id')
    .eq('app_user_id', appUserId)
    .eq('active', true)

  if (isMissingClassesSchemaError(error))
    return []
  if (error)
    throw createError({ statusCode: 500, message: error.message })

  const ids = new Set<string>()
  for (const row of data ?? []) {
    const cid = (row as { class_id?: string | null }).class_id
    if (cid)
      ids.add(cid)
  }
  return [...ids]
}

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

export async function listStudents(supabase: SupabaseClient, search?: string): Promise<StudentDTO[]> {
  const [classMap, primaryRes] = await Promise.all([
    listClassSummariesMap(supabase),
    supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, class_id, created_at, app_users(id, name, username, status)')
      .order('active', { ascending: false })
      .order('full_name', { ascending: true }),
  ])

  let rawRows: Array<Record<string, any>>
  if (isMissingClassesSchemaError(primaryRes.error)) {
    const fallbackRes = await supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, created_at, app_users(id, name, username, status)')
      .order('active', { ascending: false })
      .order('full_name', { ascending: true })

    if (fallbackRes.error) {
      throw createError({ statusCode: 500, message: fallbackRes.error.message })
    }
    rawRows = fallbackRes.data ?? []
  }
  else {
    if (primaryRes.error) {
      throw createError({ statusCode: 500, message: primaryRes.error.message })
    }
    rawRows = primaryRes.data ?? []
  }

  const students: StudentDTO[] = rawRows.map((row) => {
    const linked = Array.isArray(row.app_users) ? row.app_users[0] : row.app_users
    const classId = (row.class_id as string | null | undefined) ?? null
    return {
      id: row.id,
      full_name: row.full_name,
      contact: row.contact,
      active: row.active,
      app_user_id: row.app_user_id,
      class_id: classId,
      classInfo: classId ? (classMap.get(classId) ?? null) : null,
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
    const classMatch = (s.classInfo?.subject || '').toLowerCase().includes(q)
    return nameMatch || contactMatch || tgMatch || classMatch
  })
}

export async function createStudent(supabase: SupabaseClient, input: CreateStudentInput) {
  const { data, error } = await supabase
    .from('students')
    .insert({
      full_name: input.full_name,
      contact: input.contact || null,
      active: true,
      class_id: input.class_id ?? null,
    })
    .select('id, full_name, contact, active, app_user_id, class_id, created_at')
    .single()

  if (isMissingClassesSchemaError(error)) {
    if (input.class_id) {
      throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })
    }

    const fallbackRes = await supabase
      .from('students')
      .insert({
        full_name: input.full_name,
        contact: input.contact || null,
        active: true,
      })
      .select('id, full_name, contact, active, app_user_id, created_at')
      .single()

    if (fallbackRes.error) {
      throw createError({ statusCode: 500, message: fallbackRes.error.message })
    }
    return {
      ...fallbackRes.data,
      class_id: null,
    }
  }

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
}

export async function getStudentDetail(supabase: SupabaseClient, studentId: string): Promise<StudentDetailDTO> {
  const [classMap, primaryStudentRes, primaryPayRes] = await Promise.all([
    listClassSummariesMap(supabase),
    supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, class_id, created_at, app_users(id, name, username, status)')
      .eq('id', studentId)
      .maybeSingle(),
    supabase
      .from('payments')
      .select('id, period, amount, paid_amount, currency, status, paid_at, note')
      .eq('student_id', studentId)
      .order('period', { ascending: false }),
  ])

  let studentRow: Record<string, any> | null
  if (isMissingClassesSchemaError(primaryStudentRes.error)) {
    const fallbackStudentRes = await supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, created_at, app_users(id, name, username, status)')
      .eq('id', studentId)
      .maybeSingle()

    if (fallbackStudentRes.error)
      throw createError({ statusCode: 500, message: fallbackStudentRes.error.message })
    studentRow = fallbackStudentRes.data
  }
  else {
    if (primaryStudentRes.error)
      throw createError({ statusCode: 500, message: primaryStudentRes.error.message })
    studentRow = primaryStudentRes.data
  }

  if (!studentRow)
    throw createError({ statusCode: 404, message: 'Student not found' })

  let rawPayments: Array<{
    id: string
    period: string
    amount: number
    paid_amount?: number | null
    currency: string
    status: string
    paid_at: string | null
    note: string | null
  }>

  if (isMissingColumnError(primaryPayRes.error)) {
    const fallbackPay = await supabase
      .from('payments')
      .select('id, period, amount, currency, status, paid_at, note')
      .eq('student_id', studentId)
      .order('period', { ascending: false })

    if (fallbackPay.error)
      throw createError({ statusCode: 500, message: fallbackPay.error.message })

    rawPayments = fallbackPay.data ?? []
  }
  else {
    if (primaryPayRes.error)
      throw createError({ statusCode: 500, message: primaryPayRes.error.message })
    rawPayments = primaryPayRes.data ?? []
  }

  const linked = Array.isArray(studentRow.app_users)
    ? studentRow.app_users[0]
    : studentRow.app_users
  const classId = (studentRow.class_id as string | null | undefined) ?? null

  return {
    student: {
      id: studentRow.id,
      full_name: studentRow.full_name,
      contact: studentRow.contact,
      active: studentRow.active,
      app_user_id: studentRow.app_user_id,
      class_id: classId,
      classInfo: classId ? (classMap.get(classId) ?? null) : null,
      created_at: studentRow.created_at,
      linkedUser: linked ?? null,
    },
    payments: rawPayments.map((p) => {
      const amount = Number(p.amount) || 0
      const paidAmount
        = p.paid_amount !== undefined && p.paid_amount !== null
          ? Number(p.paid_amount) || 0
          : p.status === 'paid'
            ? amount
            : 0
      return {
        id: p.id,
        period: p.period,
        amount,
        paid_amount: paidAmount,
        currency: p.currency,
        status: (p.status || 'unpaid') as PaymentStatus,
        paid_at: p.paid_at,
        note: p.note,
      }
    }),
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
  if (input.class_id !== undefined)
    updateFields.class_id = input.class_id

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const { data, error } = await supabase
    .from('students')
    .update(updateFields)
    .eq('id', studentId)
    .select('id, full_name, contact, active, app_user_id, class_id, created_at')
    .maybeSingle()

  if (isMissingClassesSchemaError(error)) {
    if (input.class_id !== undefined && input.class_id !== null) {
      throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })
    }

    const fallbackFields = { ...updateFields }
    delete fallbackFields.class_id

    if (Object.keys(fallbackFields).length > 0) {
      const fallbackRes = await supabase
        .from('students')
        .update(fallbackFields)
        .eq('id', studentId)
        .select('id, full_name, contact, active, app_user_id, created_at')
        .maybeSingle()

      if (fallbackRes.error)
        throw createError({ statusCode: 500, message: fallbackRes.error.message })
      if (!fallbackRes.data)
        throw createError({ statusCode: 404, message: 'Student not found' })

      return {
        ...fallbackRes.data,
        class_id: null,
      }
    }

    const existingRes = await supabase
      .from('students')
      .select('id, full_name, contact, active, app_user_id, created_at')
      .eq('id', studentId)
      .maybeSingle()

    if (existingRes.error)
      throw createError({ statusCode: 500, message: existingRes.error.message })
    if (!existingRes.data)
      throw createError({ statusCode: 404, message: 'Student not found' })

    return {
      ...existingRes.data,
      class_id: null,
    }
  }

  if (error)
    throw createError({ statusCode: 500, message: error.message })
  if (!data)
    throw createError({ statusCode: 404, message: 'Student not found' })

  return data
}

export async function deleteStudent(
  supabase: SupabaseClient,
  studentId: string,
  opts: { deleteLinkedUser?: boolean, currentUserId?: string } = {},
) {
  const { data: existing, error: lookupError } = await supabase
    .from('students')
    .select('id, app_user_id')
    .eq('id', studentId)
    .maybeSingle()

  if (lookupError) {
    throw createError({ statusCode: 500, message: lookupError.message })
  }
  if (!existing) {
    throw createError({ statusCode: 404, message: 'Student not found' })
  }

  const [payDelRes, attDelRes] = await Promise.all([
    supabase.from('payments').delete().eq('student_id', studentId),
    supabase.from('attendance').delete().eq('student_id', studentId),
  ])

  if (payDelRes.error) {
    throw createError({ statusCode: 500, message: payDelRes.error.message })
  }
  if (attDelRes.error && !['42P01', 'PGRST205'].includes(attDelRes.error.code || '')) {
    throw createError({ statusCode: 500, message: attDelRes.error.message })
  }

  const { error: stuDelError } = await supabase
    .from('students')
    .delete()
    .eq('id', studentId)

  if (stuDelError) {
    throw createError({ statusCode: 500, message: stuDelError.message })
  }

  let deletedUserId: string | null = null
  if (opts.deleteLinkedUser && existing.app_user_id && existing.app_user_id !== opts.currentUserId) {
    await deleteAppUser(supabase, opts.currentUserId || '', existing.app_user_id, { deleteLinkedStudent: false })
    deletedUserId = existing.app_user_id
  }

  return { ok: true, deletedId: studentId, deletedUserId }
}
