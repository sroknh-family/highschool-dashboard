import type { CreateStudentInput, UpdateStudentInput, UpdateStudentSelfProfileInput } from '#shared/schemas/students'
import type {
  ClassSummaryDTO,
  PaymentMethod,
  PaymentStatus,
  StudentDetailDTO,
  StudentDTO,
  StudentGender,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { calculateEffectiveTuition, DEFAULT_EXCHANGE_RATE_KHR, formatStudentCode, roundCurrency, sumClassesTuition } from '#shared/utils/tuition'
import { createError } from 'h3'
import { deleteAppUser, ensureStudentRecordForUser } from './approvals.service'
import { isMissingClassesSchemaError, listClassSummariesMap } from './classes.service'
import { listLatestReceiptsByPaymentIds, listReceiptsByStudent } from './receipts.service'
import { getExchangeRateKhrSafe } from './settings.service'
import {
  addStudentToClass,
  fetchStudentClassIdsMap,
  removeStudentFromClass,
  setStudentClasses,
} from './studentClasses.service'

const CLASS_MIGRATION_HINT = 'Assigning a class requires running supabase/migrations/0005_class_grade_and_student_class.sql in Supabase SQL Editor first.'

const STUDENT_USER_EMBED = 'app_users!students_app_user_id_fkey(id, name, username, status)'

const FULL_STUDENT_SELECT = 'id, student_code, full_name, gender, contact, parent_phone, address, enrollment_date, study_time, custom_fee_override, discount_amount, is_free_tuition, notes, active, app_user_id, teacher_id, class_id, created_at'
const FULL_NO_TEACHER_STUDENT_SELECT = 'id, student_code, full_name, gender, contact, parent_phone, address, enrollment_date, study_time, custom_fee_override, discount_amount, is_free_tuition, notes, active, app_user_id, class_id, created_at'
const FULL_NO_CLASS_STUDENT_SELECT = 'id, student_code, full_name, gender, contact, parent_phone, address, enrollment_date, study_time, custom_fee_override, discount_amount, is_free_tuition, notes, active, app_user_id, created_at'
const CLASS_STUDENT_SELECT = 'id, full_name, contact, active, app_user_id, class_id, created_at'
const LEGACY_STUDENT_SELECT = 'id, full_name, contact, active, app_user_id, created_at'

function isMissingSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || err.code === '42P01'
    || err.code === 'PGRST205'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function isMissingClassIdError(err: { code?: string, message?: string } | null): boolean {
  return isMissingClassesSchemaError(err) && /class_id/i.test(err?.message || '')
}

function normalizeStudentRow(
  row: Record<string, any>,
  classMap: Map<string, ClassSummaryDTO>,
  enrolledClassIds?: string[],
  exchangeRateKhr = DEFAULT_EXCHANGE_RATE_KHR,
): StudentDTO {
  const linked = Array.isArray(row.app_users) ? row.app_users[0] : row.app_users
  const fallbackId = (row.class_id as string | null | undefined) ?? null
  const classIds = enrolledClassIds !== undefined
    ? [...new Set(enrolledClassIds.filter(Boolean))]
    : (fallbackId ? [fallbackId] : [])
  const classes = classIds
    .map(cid => classMap.get(cid))
    .filter((c): c is ClassSummaryDTO => Boolean(c))
  const classId = classIds[0] ?? null
  const classInfo = classes[0] ?? null
  const totalClassPrice = sumClassesTuition(classes, { exchangeRateKhr }).total
  const customOverride = row.custom_fee_override !== null && row.custom_fee_override !== undefined
    ? Number(row.custom_fee_override)
    : null
  const discountAmount = Math.max(0, Number(row.discount_amount) || 0)
  const isFreeTuition = Boolean(row.is_free_tuition)

  const tuition = calculateEffectiveTuition({
    classPrice: totalClassPrice,
    customFeeOverride: Number.isFinite(customOverride as number) ? customOverride : null,
    discountAmount,
    isFreeTuition,
  })

  return {
    id: row.id,
    student_code: row.student_code ?? null,
    full_name: row.full_name,
    gender: (row.gender as StudentGender | null | undefined) ?? null,
    contact: row.contact ?? null,
    parent_phone: row.parent_phone ?? null,
    address: row.address ?? null,
    enrollment_date: row.enrollment_date ?? (row.created_at ? String(row.created_at).slice(0, 10) : null),
    study_time: row.study_time ?? null,
    custom_fee_override: customOverride !== null && Number.isFinite(customOverride) ? roundCurrency(customOverride) : null,
    discount_amount: roundCurrency(discountAmount),
    is_free_tuition: isFreeTuition,
    notes: row.notes ?? null,
    effectiveMonthlyFee: tuition.netAmount,
    active: Boolean(row.active),
    app_user_id: row.app_user_id ?? null,
    teacher_id: row.teacher_id ?? null,
    class_id: classId,
    classIds,
    classInfo,
    classes,
    created_at: row.created_at,
    linkedUser: linked ?? null,
  }
}

export async function generateNextStudentCode(supabase: SupabaseClient, year = new Date().getUTCFullYear()): Promise<string | null> {
  const prefix = `STU-${year}-`
  const { data, error } = await supabase
    .from('students')
    .select('student_code')

  if (error) {
    if (isMissingSchemaError(error))
      return null
    throw createError({ statusCode: 500, message: error.message })
  }

  let maxSeq = 0
  for (const row of data ?? []) {
    const code = String((row as { student_code?: string | null }).student_code || '')
    if (!code.startsWith(prefix))
      continue
    const num = Number(code.slice(prefix.length))
    if (Number.isInteger(num) && num > maxSeq) {
      maxSeq = num
    }
  }
  return formatStudentCode(year, maxSeq + 1)
}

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

  let studentRows: Array<{ id: string, class_id?: string | null }> = []
  const primary = await supabase
    .from('students')
    .select('id, class_id')
    .eq('app_user_id', appUserId)
    .eq('active', true)

  if (!primary.error) {
    studentRows = (primary.data ?? []) as Array<{ id: string, class_id?: string | null }>
  }
  else if (isMissingClassesSchemaError(primary.error)) {
    const fb = await supabase
      .from('students')
      .select('id')
      .eq('app_user_id', appUserId)
      .eq('active', true)
    if (fb.error)
      throw createError({ statusCode: 500, message: fb.error.message })
    studentRows = ((fb.data ?? []) as Array<{ id: string }>).map(r => ({ id: r.id, class_id: null }))
  }
  else {
    throw createError({ statusCode: 500, message: primary.error.message })
  }

  if (studentRows.length === 0)
    return []

  const classIdsMap = await fetchStudentClassIdsMap(supabase, studentRows)
  const ids = new Set<string>()
  for (const row of studentRows) {
    for (const cid of classIdsMap.get(row.id) ?? []) {
      ids.add(cid)
    }
  }
  return [...ids]
}

/**
 * Resolve active assigned class IDs AND unique grade levels (e.g. Grade 9)
 * for an authenticated Telegram account (`app_users.id`).
 * Students see all documents for their enrolled grade across every academic year,
 * while class-specific documents remain scoped to their enrolled class IDs.
 */
export async function getStudentAccessScopeForUser(
  supabase: SupabaseClient,
  appUserId: string,
): Promise<{ classIds: string[], grades: string[] }> {
  const classIds = await getStudentClassIdsForUser(supabase, appUserId)
  if (classIds.length === 0)
    return { classIds: [], grades: [] }

  const classMap = await listClassSummariesMap(supabase)
  const gradeSet = new Set<string>()
  for (const cid of classIds) {
    const grade = classMap.get(cid)?.grade
    if (grade)
      gradeSet.add(grade)
  }

  return {
    classIds,
    grades: [...gradeSet],
  }
}

export async function listStudents(
  supabase: SupabaseClient,
  search?: string,
  filters: { classId?: string, status?: string } = {},
): Promise<StudentDTO[]> {
  const [classMap, exchangeRateKhr, primaryRes] = await Promise.all([
    listClassSummariesMap(supabase),
    getExchangeRateKhrSafe(supabase),
    supabase
      .from('students')
      .select(`${FULL_STUDENT_SELECT}, ${STUDENT_USER_EMBED}`)
      .order('active', { ascending: false })
      .order('full_name', { ascending: true }),
  ])

  let rawRows: Array<Record<string, any>>
  if (isMissingSchemaError(primaryRes.error)) {
    const selects = [
      FULL_NO_TEACHER_STUDENT_SELECT,
      FULL_NO_CLASS_STUDENT_SELECT,
      CLASS_STUDENT_SELECT,
      LEGACY_STUDENT_SELECT,
    ]
    let resolved: Array<Record<string, any>> | null = null
    let lastError = primaryRes.error
    for (const cols of selects) {
      const res = await supabase
        .from('students')
        .select(`${cols}, ${STUDENT_USER_EMBED}`)
        .order('active', { ascending: false })
        .order('full_name', { ascending: true })

      if (!res.error) {
        resolved = (res.data ?? []) as Array<Record<string, any>>
        break
      }
      lastError = res.error
      if (!isMissingSchemaError(res.error) && !isMissingClassesSchemaError(res.error)) {
        throw createError({ statusCode: 500, message: res.error.message })
      }
    }
    if (!resolved) {
      throw createError({ statusCode: 500, message: lastError?.message || 'Failed to load students' })
    }
    rawRows = resolved
  }
  else {
    if (primaryRes.error) {
      throw createError({ statusCode: 500, message: primaryRes.error.message })
    }
    rawRows = primaryRes.data ?? []
  }

  const studentClassMap = await fetchStudentClassIdsMap(
    supabase,
    rawRows as Array<{ id: string, class_id?: string | null }>,
  )
  let students = rawRows.map(row => normalizeStudentRow(row, classMap, studentClassMap.get(row.id), exchangeRateKhr))

  if (filters.status === 'active') {
    students = students.filter(s => s.active)
  }
  else if (filters.status === 'inactive') {
    students = students.filter(s => !s.active)
  }

  if (filters.classId === 'none' || filters.classId === 'unassigned') {
    students = students.filter(s => s.classIds.length === 0)
  }
  else if (filters.classId && filters.classId !== 'all') {
    const targetClassId = filters.classId
    students = students.filter(s => s.classIds.includes(targetClassId))
  }

  const q = String(search || '').trim().toLowerCase()
  if (!q)
    return students

  return students.filter((s) => {
    const nameMatch = s.full_name.toLowerCase().includes(q)
    const codeMatch = (s.student_code || '').toLowerCase().includes(q)
    const contactMatch = (s.contact || '').toLowerCase().includes(q)
    const parentPhoneMatch = (s.parent_phone || '').toLowerCase().includes(q)
    const tgMatch = (s.linkedUser?.username || '').toLowerCase().includes(q)
    const classMatch = s.classes.some(c =>
      c.subject.toLowerCase().includes(q)
      || (c.grade || '').toLowerCase().includes(q)
      || (c.group_name || '').toLowerCase().includes(q),
    )
    return nameMatch || codeMatch || contactMatch || parentPhoneMatch || tgMatch || classMatch
  })
}

export async function createStudent(supabase: SupabaseClient, input: CreateStudentInput) {
  const enrollmentDate = input.enrollment_date || new Date().toISOString().slice(0, 10)
  const enrollmentYear = Number(enrollmentDate.slice(0, 4)) || new Date().getUTCFullYear()
  const hasExplicitCode = Boolean(input.student_code?.trim())
  const resolvedClassIds = input.class_ids !== undefined
    ? [...new Set(input.class_ids)]
    : (input.class_id ? [input.class_id] : [])
  const primaryClassId = resolvedClassIds[0] ?? null

  let createdRow: Record<string, any> | null = null
  const maxAttempts = hasExplicitCode ? 1 : 3

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const generatedCode = hasExplicitCode
      ? input.student_code!.trim()
      : (await generateNextStudentCode(supabase, enrollmentYear))

    const fullPayload: Record<string, unknown> = {
      full_name: input.full_name,
      contact: input.contact || null,
      active: true,
      class_id: primaryClassId,
      student_code: generatedCode,
      gender: input.gender ?? null,
      parent_phone: input.parent_phone || null,
      address: input.address || null,
      enrollment_date: enrollmentDate,
      study_time: input.study_time || null,
      custom_fee_override: input.custom_fee_override ?? null,
      discount_amount: input.discount_amount ?? 0,
      is_free_tuition: input.is_free_tuition ?? false,
      notes: input.notes || null,
    }

    const { data, error } = await supabase
      .from('students')
      .insert(fullPayload)
      .select(FULL_STUDENT_SELECT)
      .single()

    if (error?.code === '23505') {
      if (hasExplicitCode)
        throw createError({ statusCode: 409, message: 'A student with this student code already exists.' })
      if (attempt < maxAttempts - 1)
        continue
    }

    if (isMissingSchemaError(error)) {
      if (isMissingClassIdError(error) && resolvedClassIds.length > 0) {
        throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })
      }

      const noTeacherRes = await supabase
        .from('students')
        .insert(fullPayload)
        .select(FULL_NO_TEACHER_STUDENT_SELECT)
        .single()

      if (!noTeacherRes.error) {
        createdRow = noTeacherRes.data
        break
      }

      const noClassPayload = { ...fullPayload }
      delete noClassPayload.class_id
      const noClassRes = await supabase
        .from('students')
        .insert(noClassPayload)
        .select(FULL_NO_CLASS_STUDENT_SELECT)
        .single()

      if (!noClassRes.error) {
        createdRow = {
          ...noClassRes.data,
          class_id: null,
        }
        break
      }

      if (noClassRes.error.code === '23505') {
        if (hasExplicitCode)
          throw createError({ statusCode: 409, message: 'A student with this student code already exists.' })
        if (attempt < maxAttempts - 1)
          continue
      }

      if (isMissingSchemaError(noClassRes.error)) {
        const classRes = await supabase
          .from('students')
          .insert({
            full_name: input.full_name,
            contact: input.contact || null,
            active: true,
            class_id: primaryClassId,
          })
          .select(CLASS_STUDENT_SELECT)
          .single()

        if (!classRes.error) {
          createdRow = classRes.data
          break
        }
        else if (isMissingClassesSchemaError(classRes.error)) {
          if (resolvedClassIds.length > 0) {
            throw createError({ statusCode: 400, message: CLASS_MIGRATION_HINT })
          }

          const fallbackRes = await supabase
            .from('students')
            .insert({
              full_name: input.full_name,
              contact: input.contact || null,
              active: true,
            })
            .select(LEGACY_STUDENT_SELECT)
            .single()

          if (fallbackRes.error) {
            throw createError({ statusCode: 500, message: fallbackRes.error.message })
          }
          createdRow = {
            ...fallbackRes.data,
            class_id: null,
          }
          break
        }
        else {
          throw createError({ statusCode: 500, message: classRes.error.message })
        }
      }
      else {
        throw createError({ statusCode: 500, message: noClassRes.error.message })
      }
    }
    else {
      if (error) {
        throw createError({ statusCode: 500, message: error.message })
      }
      createdRow = data
      break
    }
  }

  if (createdRow && resolvedClassIds.length > 0) {
    const syncedIds = await setStudentClasses(supabase, String(createdRow.id), resolvedClassIds)
    return {
      ...createdRow,
      class_id: syncedIds[0] ?? null,
      classIds: syncedIds,
    }
  }

  return createdRow ? { ...createdRow, classIds: [] } : createdRow
}

export async function getStudentDetail(supabase: SupabaseClient, studentId: string): Promise<StudentDetailDTO> {
  const [classMap, exchangeRateKhr, primaryStudentRes, primaryPayRes, receipts] = await Promise.all([
    listClassSummariesMap(supabase),
    getExchangeRateKhrSafe(supabase),
    supabase
      .from('students')
      .select(`${FULL_STUDENT_SELECT}, ${STUDENT_USER_EMBED}`)
      .eq('id', studentId)
      .maybeSingle(),
    supabase
      .from('payments')
      .select('id, period, base_amount, discount_amount, adjustment_amount, amount, paid_amount, currency, status, due_date, payment_method, reference_no, payer_masked, paid_at, note')
      .eq('student_id', studentId)
      .order('period', { ascending: false }),
    listReceiptsByStudent(supabase, studentId),
  ])

  let studentRow: Record<string, any> | null = null
  if (isMissingSchemaError(primaryStudentRes.error)) {
    const selects = [
      FULL_NO_TEACHER_STUDENT_SELECT,
      FULL_NO_CLASS_STUDENT_SELECT,
      CLASS_STUDENT_SELECT,
      LEGACY_STUDENT_SELECT,
    ]
    let found = false
    let lastError = primaryStudentRes.error
    for (const cols of selects) {
      const res = await supabase
        .from('students')
        .select(`${cols}, ${STUDENT_USER_EMBED}`)
        .eq('id', studentId)
        .maybeSingle()

      if (!res.error) {
        studentRow = res.data
        found = true
        break
      }
      lastError = res.error
      if (!isMissingSchemaError(res.error) && !isMissingClassesSchemaError(res.error)) {
        throw createError({ statusCode: 500, message: res.error.message })
      }
    }
    if (!found) {
      throw createError({ statusCode: 500, message: lastError?.message || 'Failed to load student' })
    }
  }
  else {
    if (primaryStudentRes.error)
      throw createError({ statusCode: 500, message: primaryStudentRes.error.message })
    studentRow = primaryStudentRes.data
  }

  if (!studentRow)
    throw createError({ statusCode: 404, message: 'Student not found' })

  let rawPayments: Array<Record<string, any>>
  if (isMissingSchemaError(primaryPayRes.error)) {
    const withRefRes = await supabase
      .from('payments')
      .select('id, period, base_amount, discount_amount, adjustment_amount, amount, paid_amount, currency, status, due_date, payment_method, reference_no, paid_at, note')
      .eq('student_id', studentId)
      .order('period', { ascending: false })

    if (!withRefRes.error) {
      rawPayments = withRefRes.data ?? []
    }
    else {
      const withPartialRes = await supabase
        .from('payments')
        .select('id, period, amount, paid_amount, currency, status, paid_at, note')
        .eq('student_id', studentId)
        .order('period', { ascending: false })

      if (!withPartialRes.error) {
        rawPayments = withPartialRes.data ?? []
      }
      else if (isMissingSchemaError(withPartialRes.error)) {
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
        throw createError({ statusCode: 500, message: withPartialRes.error.message })
      }
    }
  }
  else {
    if (primaryPayRes.error)
      throw createError({ statusCode: 500, message: primaryPayRes.error.message })
    rawPayments = primaryPayRes.data ?? []
  }

  const paymentIds = rawPayments.map(p => p.id).filter(Boolean)
  const [receiptsMap, studentClassMap, rawPaywayTxs] = await Promise.all([
    listLatestReceiptsByPaymentIds(supabase, paymentIds),
    fetchStudentClassIdsMap(supabase, [studentRow as { id: string, class_id?: string | null }]),
    (async (): Promise<Array<Record<string, any>>> => {
      try {
        const paywayTxRes = await supabase
          .from('payway_transactions')
          .select('id, tran_id, student_id, teacher_id, class_id, billing_month, period, expected_amount, charged_amount, charged_currency, method, payment_option, provider, status, payer_masked, payer_account, apv, bank_ref, created_at, paid_at, expires_at')
          .eq('student_id', studentId)
          .order('created_at', { ascending: false })
          .limit(25)

        if (!paywayTxRes.error)
          return paywayTxRes.data ?? []

        if (isMissingSchemaError(paywayTxRes.error)) {
          const legacyTxRes = await supabase
            .from('payway_transactions')
            .select('id, tran_id, student_id, period, charged_amount, charged_currency, payment_option, status, payer_account, apv, bank_ref, created_at, paid_at, expires_at')
            .eq('student_id', studentId)
            .order('created_at', { ascending: false })
            .limit(25)
          if (!legacyTxRes.error)
            return legacyTxRes.data ?? []
        }
      }
      catch {
        // Older deployments or mock DBs without payway_transactions table
      }
      return []
    })(),
  ])

  return {
    student: normalizeStudentRow(studentRow, classMap, studentClassMap.get(studentRow.id), exchangeRateKhr),
    payments: rawPayments.map((p) => {
      const amount = Number(p.amount) || 0
      const baseAmount = p.base_amount !== null && p.base_amount !== undefined ? (Number(p.base_amount) || 0) : amount
      const discountAmount = Number(p.discount_amount) || 0
      const adjustmentAmount = Number(p.adjustment_amount) || 0
      const paidAmount
        = p.paid_amount !== undefined && p.paid_amount !== null
          ? Number(p.paid_amount) || 0
          : p.status === 'paid'
            ? amount
            : 0
      const latestReceipt = receiptsMap.get(p.id)
      return {
        id: p.id,
        period: p.period,
        base_amount: roundCurrency(baseAmount),
        discount_amount: roundCurrency(discountAmount),
        adjustment_amount: roundCurrency(adjustmentAmount),
        amount: roundCurrency(amount),
        paid_amount: roundCurrency(paidAmount),
        currency: p.currency || 'USD',
        status: (p.status || 'unpaid') as PaymentStatus,
        due_date: p.due_date ?? null,
        payment_method: (p.payment_method || 'cash') as PaymentMethod,
        reference_no: p.reference_no ?? null,
        payer_masked: p.payer_masked ?? null,
        paid_at: p.paid_at ?? null,
        note: p.note ?? null,
        receiptId: latestReceipt?.id ?? null,
        receiptNumber: latestReceipt?.receipt_number ?? null,
      }
    }),
    receipts,
    paywayTransactions: rawPaywayTxs.map(tx => ({
      id: String(tx.id),
      tran_id: String(tx.tran_id),
      student_id: String(tx.student_id),
      teacher_id: tx.teacher_id ? String(tx.teacher_id) : null,
      class_id: tx.class_id ? String(tx.class_id) : null,
      billing_month: tx.billing_month ? String(tx.billing_month) : (tx.period ? String(tx.period).slice(0, 7) : null),
      expected_amount: tx.expected_amount !== undefined && tx.expected_amount !== null ? roundCurrency(Number(tx.expected_amount)) : null,
      amount: roundCurrency(Number(tx.charged_amount) || 0),
      currency: String(tx.charged_currency || 'USD'),
      method: (tx.method === 'card' || tx.payment_option === 'cards') ? 'card' : 'khqr',
      provider: String(tx.provider || 'payway'),
      status: String(tx.status || 'pending'),
      payer_masked: tx.payer_masked ? String(tx.payer_masked) : (tx.payer_account ? String(tx.payer_account) : null),
      apv: tx.apv ? String(tx.apv) : null,
      bank_ref: tx.bank_ref ? String(tx.bank_ref) : null,
      created_at: String(tx.created_at),
      paid_at: tx.paid_at ? String(tx.paid_at) : null,
      expires_at: String(tx.expires_at),
    })),
  }
}

export async function updateStudent(supabase: SupabaseClient, studentId: string, input: UpdateStudentInput) {
  const updateFields: Record<string, unknown> = {}
  if (input.student_code !== undefined)
    updateFields.student_code = input.student_code || null
  if (input.full_name !== undefined)
    updateFields.full_name = input.full_name
  if (input.gender !== undefined)
    updateFields.gender = input.gender
  if (input.contact !== undefined)
    updateFields.contact = input.contact || null
  if (input.parent_phone !== undefined)
    updateFields.parent_phone = input.parent_phone || null
  if (input.address !== undefined)
    updateFields.address = input.address || null
  if (input.enrollment_date !== undefined)
    updateFields.enrollment_date = input.enrollment_date || null
  if (input.study_time !== undefined)
    updateFields.study_time = input.study_time || null
  if (input.custom_fee_override !== undefined)
    updateFields.custom_fee_override = input.custom_fee_override
  if (input.discount_amount !== undefined)
    updateFields.discount_amount = input.discount_amount
  if (input.is_free_tuition !== undefined)
    updateFields.is_free_tuition = input.is_free_tuition
  if (input.notes !== undefined)
    updateFields.notes = input.notes || null
  if (input.active !== undefined)
    updateFields.active = input.active
  if (input.app_user_id !== undefined)
    updateFields.app_user_id = input.app_user_id

  const hasClassMutation = input.class_ids !== undefined
    || input.add_class_id !== undefined
    || input.remove_class_id !== undefined
    || input.class_id !== undefined

  if (Object.keys(updateFields).length === 0 && !hasClassMutation) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  let updatedRow: Record<string, any> | null = null

  if (Object.keys(updateFields).length > 0) {
    const { data, error } = await supabase
      .from('students')
      .update(updateFields)
      .eq('id', studentId)
      .select(FULL_STUDENT_SELECT)
      .maybeSingle()

    if (isMissingSchemaError(error)) {
      const noTeacherRes = await supabase
        .from('students')
        .update(updateFields)
        .eq('id', studentId)
        .select(FULL_NO_TEACHER_STUDENT_SELECT)
        .maybeSingle()

      if (!noTeacherRes.error) {
        if (!noTeacherRes.data)
          throw createError({ statusCode: 404, message: 'Student not found' })
        updatedRow = noTeacherRes.data
      }

      if (!updatedRow) {
        const noClassFields = { ...updateFields }
        delete noClassFields.class_id

        if (Object.keys(noClassFields).length > 0) {
          const noClassRes = await supabase
            .from('students')
            .update(noClassFields)
            .eq('id', studentId)
            .select(FULL_NO_CLASS_STUDENT_SELECT)
            .maybeSingle()

          if (!noClassRes.error) {
            if (!noClassRes.data)
              throw createError({ statusCode: 404, message: 'Student not found' })
            updatedRow = {
              ...noClassRes.data,
              class_id: null,
            }
          }
          else if (!isMissingSchemaError(noClassRes.error)) {
            throw createError({ statusCode: 500, message: noClassRes.error.message })
          }
        }
      }

      if (!updatedRow) {
        const classFields: Record<string, unknown> = {}
        if (input.full_name !== undefined)
          classFields.full_name = input.full_name
        if (input.contact !== undefined)
          classFields.contact = input.contact || null
        if (input.active !== undefined)
          classFields.active = input.active
        if (input.app_user_id !== undefined)
          classFields.app_user_id = input.app_user_id

        if (Object.keys(classFields).length > 0) {
          const classRes = await supabase
            .from('students')
            .update(classFields)
            .eq('id', studentId)
            .select(CLASS_STUDENT_SELECT)
            .maybeSingle()

          if (!classRes.error) {
            if (!classRes.data)
              throw createError({ statusCode: 404, message: 'Student not found' })
            updatedRow = classRes.data
          }
          else if (isMissingClassesSchemaError(classRes.error)) {
            const fallbackRes = await supabase
              .from('students')
              .update(classFields)
              .eq('id', studentId)
              .select(LEGACY_STUDENT_SELECT)
              .maybeSingle()

            if (fallbackRes.error)
              throw createError({ statusCode: 500, message: fallbackRes.error.message })
            if (!fallbackRes.data)
              throw createError({ statusCode: 404, message: 'Student not found' })
            updatedRow = {
              ...fallbackRes.data,
              class_id: null,
            }
          }
          else {
            throw createError({ statusCode: 500, message: classRes.error.message })
          }
        }
      }
    }
    else {
      if (error)
        throw createError({ statusCode: 500, message: error.message })
      if (!data)
        throw createError({ statusCode: 404, message: 'Student not found' })
      updatedRow = data
    }
  }

  let latestClassIds: string[] | undefined
  if (input.class_ids !== undefined) {
    latestClassIds = await setStudentClasses(supabase, studentId, input.class_ids)
  }
  else if (input.class_id !== undefined) {
    latestClassIds = await setStudentClasses(supabase, studentId, input.class_id ? [input.class_id] : [])
  }
  if (input.add_class_id) {
    latestClassIds = await addStudentToClass(supabase, studentId, input.add_class_id)
  }
  if (input.remove_class_id) {
    latestClassIds = await removeStudentFromClass(supabase, studentId, input.remove_class_id)
  }

  if (!updatedRow) {
    const existingRes = await supabase
      .from('students')
      .select(FULL_STUDENT_SELECT)
      .eq('id', studentId)
      .maybeSingle()

    if (!existingRes.error && existingRes.data) {
      updatedRow = existingRes.data
    }
    else if (isMissingSchemaError(existingRes.error)) {
      const fb = await supabase
        .from('students')
        .select(LEGACY_STUDENT_SELECT)
        .eq('id', studentId)
        .maybeSingle()
      if (fb.error)
        throw createError({ statusCode: 500, message: fb.error.message })
      if (!fb.data)
        throw createError({ statusCode: 404, message: 'Student not found' })
      updatedRow = {
        ...fb.data,
        class_id: latestClassIds?.[0] ?? null,
      }
    }
    else if (existingRes.error) {
      throw createError({ statusCode: 500, message: existingRes.error.message })
    }
    else {
      throw createError({ statusCode: 404, message: 'Student not found' })
    }
  }

  return latestClassIds !== undefined
    ? { ...updatedRow, class_id: latestClassIds[0] ?? null, classIds: latestClassIds }
    : updatedRow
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

  try {
    await supabase.from('student_classes').delete().eq('student_id', studentId)
  }
  catch {
    // Best-effort cleanup when 0013 migration is not applied or omitted in test mocks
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

  return { ok: true, deletedId: studentId, deletedUserId, previousUserId: existing.app_user_id ?? null }
}

export async function updateStudentSelfProfile(
  supabase: SupabaseClient,
  appUserId: string,
  input: UpdateStudentSelfProfileInput,
) {
  const student = await ensureStudentRecordForUser(supabase, appUserId)
  if (student.active === false) {
    throw createError({ statusCode: 403, message: 'Your student account is currently inactive. Please contact your teacher.' })
  }

  const patch: Record<string, unknown> = {
    full_name: input.full_name,
  }
  if (input.contact !== undefined)
    patch.contact = input.contact
  if (input.parent_phone !== undefined)
    patch.parent_phone = input.parent_phone
  if (input.gender !== undefined)
    patch.gender = input.gender
  if (input.address !== undefined)
    patch.address = input.address

  const updated = await updateStudent(supabase, String(student.id), patch as any)
  return updated ? { ...updated, notes: null } : updated
}
