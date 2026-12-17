import type { LivePulseDTO, LiveTopic, UserRole } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import { computeRevisionHash } from '../utils/liveHash'

function isMissingSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || err.code === '42P01'
    || err.code === 'PGRST205'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

const ANNOUNCEMENT_REVISION_LADDER = [
  'id, title, body, category, class_id, target_class_ids, pinned, published, event_date, start_time, end_time, created_at, updated_at',
  'id, title, body, category, class_id, pinned, published, created_at',
  'id, title, body, pinned, published, created_at',
] as const

async function fetchAnnouncementsRevision(supabase: SupabaseClient, includeDrafts: boolean): Promise<string> {
  let lastError: { message?: string } | null = null

  for (const cols of ANNOUNCEMENT_REVISION_LADDER) {
    let query = supabase
      .from('announcements')
      .select(cols)
      .order('created_at', { ascending: false })

    if (!includeDrafts)
      query = query.eq('published', true)

    const res = await query
    if (!res.error)
      return computeRevisionHash(res.data ?? [])

    lastError = res.error
    if (!isMissingSchemaError(res.error))
      throw createError({ statusCode: 500, message: res.error.message })
  }

  throw createError({ statusCode: 500, message: lastError?.message || 'Failed to compute announcements revision' })
}

async function fetchDocumentFoldersRevisionRows(supabase: SupabaseClient): Promise<Array<Record<string, any>>> {
  try {
    const { data, error } = await supabase
      .from('document_folders')
      .select('id, name, parent_id, grade, academic_year, class_id, is_public, updated_at')
      .order('updated_at', { ascending: false })

    if (error)
      return []
    return (data ?? []) as unknown as Array<Record<string, any>>
  }
  catch {
    return []
  }
}

async function fetchDocumentsRevision(supabase: SupabaseClient): Promise<string> {
  const [primary, folderRows] = await Promise.all([
    supabase
      .from('documents')
      .select('id, title, description, category, class_id, grade, academic_year, folder_id, is_public, created_at')
      .order('created_at', { ascending: false }),
    fetchDocumentFoldersRevisionRows(supabase),
  ])

  if (isMissingSchemaError(primary.error)) {
    const selects = [
      'id, title, description, category, class_id, grade, academic_year, created_at',
      'id, title, description, category, class_id, created_at',
      'id, title, description, created_at',
    ]
    let lastError = primary.error
    for (const cols of selects) {
      const fallback = await supabase
        .from('documents')
        .select(cols)
        .order('created_at', { ascending: false })

      if (!fallback.error)
        return computeRevisionHash([...(fallback.data ?? []), ...folderRows])
      lastError = fallback.error
      if (!isMissingSchemaError(fallback.error))
        throw createError({ statusCode: 500, message: fallback.error.message })
    }
    throw createError({ statusCode: 500, message: lastError?.message || 'Failed to compute documents revision' })
  }

  if (primary.error)
    throw createError({ statusCode: 500, message: primary.error.message })

  return computeRevisionHash([...(primary.data ?? []), ...folderRows])
}

async function fetchClassRequestsRevisionRows(
  supabase: SupabaseClient,
  selectCols: string,
): Promise<Array<Record<string, any>>> {
  try {
    const { data, error } = await supabase
      .from('class_enrollment_requests')
      .select(selectCols)
      .order('updated_at', { ascending: false })

    if (error) {
      if (isMissingSchemaError(error))
        return []
      return []
    }
    return (data ?? []) as unknown as Array<Record<string, any>>
  }
  catch {
    return []
  }
}

async function fetchStudentClassesRevisionRows(supabase: SupabaseClient): Promise<Array<Record<string, any>>> {
  try {
    const { data, error } = await supabase
      .from('student_classes')
      .select('student_id, class_id, enrolled_at')
      .order('enrolled_at', { ascending: false })

    if (error)
      return []
    return (data ?? []) as unknown as Array<Record<string, any>>
  }
  catch {
    return []
  }
}

async function fetchClassOverridesRevisionRows(supabase: SupabaseClient): Promise<Array<Record<string, any>>> {
  try {
    const { data, error } = await supabase
      .from('class_session_overrides')
      .select('id, class_id, original_date, status, reason, makeup_date, makeup_start_time, makeup_end_time, updated_at')
      .order('updated_at', { ascending: false })

    if (error)
      return []
    return (data ?? []) as unknown as Array<Record<string, any>>
  }
  catch {
    return []
  }
}

async function fetchClassesRevision(supabase: SupabaseClient, includeInactive: boolean): Promise<string> {
  let query = supabase
    .from('classes')
    .select('id, subject, grade, group_name, teacher_name, schedule_time, price, currency, active, updated_at')
    .order('created_at', { ascending: false })

  if (!includeInactive)
    query = query.eq('active', true)

  const [{ data, error }, overrideRows, classReqRows, stuClassRows] = includeInactive
    ? await Promise.all([
        query,
        fetchClassOverridesRevisionRows(supabase),
        fetchClassRequestsRevisionRows(supabase, 'id, status, updated_at'),
        fetchStudentClassesRevisionRows(supabase),
      ])
    : await Promise.all([
        query,
        fetchClassOverridesRevisionRows(supabase),
        Promise.resolve([] as Array<Record<string, any>>),
        Promise.resolve([] as Array<Record<string, any>>),
      ])

  if (error) {
    if (isMissingSchemaError(error)) {
      let fallbackQuery = supabase
        .from('classes')
        .select('id, subject, teacher_name, schedule_time, price, currency, active, updated_at')
        .order('created_at', { ascending: false })

      if (!includeInactive)
        fallbackQuery = fallbackQuery.eq('active', true)

      const fallback = await fallbackQuery
      if (fallback.error) {
        if (isMissingSchemaError(fallback.error))
          return 'unmigrated'
        throw createError({ statusCode: 500, message: fallback.error.message })
      }
      return computeRevisionHash([...(fallback.data ?? []), ...overrideRows, ...classReqRows, ...stuClassRows])
    }
    throw createError({ statusCode: 500, message: error.message })
  }

  return computeRevisionHash([...(data ?? []), ...overrideRows, ...classReqRows, ...stuClassRows])
}

async function fetchScheduleRevision(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase
    .from('class_schedule')
    .select('id, weekday, start_time, end_time, room')
    .order('weekday', { ascending: true })

  if (error)
    throw createError({ statusCode: 500, message: error.message })

  return computeRevisionHash(data ?? [])
}

async function fetchApprovalsRevision(supabase: SupabaseClient): Promise<string> {
  const [{ data, error }, classReqRows] = await Promise.all([
    supabase
      .from('app_users')
      .select('id, name, username, role, status, approved_at, created_at')
      .order('created_at', { ascending: false }),
    fetchClassRequestsRevisionRows(supabase, 'id, status, class_id, updated_at'),
  ])

  if (error)
    throw createError({ statusCode: 500, message: error.message })

  return computeRevisionHash([...(data ?? []), ...classReqRows])
}

async function fetchStudentsRevision(supabase: SupabaseClient): Promise<string> {
  const [primary, stuClassRows] = await Promise.all([
    supabase
      .from('students')
      .select('id, full_name, student_code, contact, active, app_user_id, class_id, custom_fee_override, discount_amount, is_free_tuition')
      .order('id', { ascending: true }),
    fetchStudentClassesRevisionRows(supabase),
  ])

  if (isMissingSchemaError(primary.error)) {
    const selects = [
      'id, full_name, contact, active, app_user_id, class_id',
      'id, full_name, contact, active, app_user_id',
    ]
    let lastError = primary.error
    for (const cols of selects) {
      const fallback = await supabase
        .from('students')
        .select(cols)
        .order('id', { ascending: true })

      if (!fallback.error)
        return computeRevisionHash([...(fallback.data ?? []), ...stuClassRows])
      lastError = fallback.error
      if (!isMissingSchemaError(fallback.error))
        throw createError({ statusCode: 500, message: fallback.error.message })
    }

    throw createError({ statusCode: 500, message: lastError?.message || 'Failed to compute students revision' })
  }

  if (primary.error)
    throw createError({ statusCode: 500, message: primary.error.message })

  return computeRevisionHash([...(primary.data ?? []), ...stuClassRows])
}

async function fetchPaymentsRevision(supabase: SupabaseClient): Promise<string> {
  const primary = await supabase
    .from('payments')
    .select('id, student_id, period, amount, paid_amount, status, payment_method, reference_no, paid_at, note')
    .order('period', { ascending: false })

  if (isMissingSchemaError(primary.error)) {
    const selects = [
      'id, student_id, period, amount, paid_amount, status, paid_at, note',
      'id, student_id, period, amount, status, paid_at, note',
    ]
    let lastError = primary.error
    for (const cols of selects) {
      const fallback = await supabase
        .from('payments')
        .select(cols)
        .order('period', { ascending: false })

      if (!fallback.error)
        return computeRevisionHash(fallback.data ?? [])
      lastError = fallback.error
      if (!isMissingSchemaError(fallback.error))
        throw createError({ statusCode: 500, message: fallback.error.message })
    }
    throw createError({ statusCode: 500, message: lastError?.message || 'Failed to compute payments revision' })
  }

  if (primary.error)
    throw createError({ statusCode: 500, message: primary.error.message })

  return computeRevisionHash(primary.data ?? [])
}

async function fetchStudentSelfRevisions(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ students: string, payments: string }> {
  let ownStudentRows: Array<Record<string, any>> = []
  const stuPrimary = await supabase
    .from('students')
    .select('id, full_name, student_code, contact, parent_phone, gender, address, active, class_id, custom_fee_override, discount_amount, is_free_tuition')
    .eq('app_user_id', userId)
    .order('id', { ascending: true })

  if (!stuPrimary.error) {
    ownStudentRows = (stuPrimary.data ?? []) as unknown as Array<Record<string, any>>
  }
  else if (isMissingSchemaError(stuPrimary.error)) {
    for (const cols of ['id, full_name, contact, active, class_id', 'id, full_name, contact, active']) {
      const fb = await supabase
        .from('students')
        .select(cols)
        .eq('app_user_id', userId)
        .order('id', { ascending: true })
      if (!fb.error) {
        ownStudentRows = (fb.data ?? []) as unknown as Array<Record<string, any>>
        break
      }
      if (!isMissingSchemaError(fb.error))
        break
    }
  }
  else {
    throw createError({ statusCode: 500, message: stuPrimary.error.message })
  }

  const studentIds = ownStudentRows.map(s => s.id).filter((id): id is string => typeof id === 'string' && id.length > 0)

  let ownClassReqs: Array<Record<string, any>> = []
  try {
    const reqRes = await supabase
      .from('class_enrollment_requests')
      .select('id, class_id, status, note, updated_at')
      .eq('app_user_id', userId)
      .order('updated_at', { ascending: false })
    if (!reqRes.error)
      ownClassReqs = (reqRes.data ?? []) as unknown as Array<Record<string, any>>
  }
  catch {
    ownClassReqs = []
  }

  if (studentIds.length === 0) {
    return {
      students: computeRevisionHash([...ownStudentRows, ...ownClassReqs]),
      payments: computeRevisionHash([]),
    }
  }

  let ownStuClasses: Array<Record<string, any>> = []
  try {
    const scRes = await supabase
      .from('student_classes')
      .select('student_id, class_id, enrolled_at')
      .in('student_id', studentIds)
      .order('enrolled_at', { ascending: false })
    if (!scRes.error)
      ownStuClasses = (scRes.data ?? []) as unknown as Array<Record<string, any>>
  }
  catch {
    ownStuClasses = []
  }

  let ownPayments: Array<Record<string, any>> = []
  const payPrimary = await supabase
    .from('payments')
    .select('id, student_id, period, amount, paid_amount, status, due_date, payment_method, reference_no, paid_at')
    .in('student_id', studentIds)
    .order('period', { ascending: false })

  if (!payPrimary.error) {
    ownPayments = (payPrimary.data ?? []) as unknown as Array<Record<string, any>>
  }
  else if (isMissingSchemaError(payPrimary.error)) {
    for (const cols of ['id, student_id, period, amount, paid_amount, status, paid_at', 'id, student_id, period, amount, status, paid_at']) {
      const fb = await supabase
        .from('payments')
        .select(cols)
        .in('student_id', studentIds)
        .order('period', { ascending: false })
      if (!fb.error) {
        ownPayments = (fb.data ?? []) as unknown as Array<Record<string, any>>
        break
      }
      if (!isMissingSchemaError(fb.error))
        break
    }
  }
  else {
    throw createError({ statusCode: 500, message: payPrimary.error.message })
  }

  let ownReceipts: Array<Record<string, any>> = []
  try {
    const rcpRes = await supabase
      .from('receipts')
      .select('id, receipt_number, payment_id, amount_paid, remaining_balance, created_at')
      .in('student_id', studentIds)
      .order('created_at', { ascending: false })
    if (!rcpRes.error)
      ownReceipts = (rcpRes.data ?? []) as unknown as Array<Record<string, any>>
  }
  catch {
    ownReceipts = []
  }

  return {
    students: computeRevisionHash([...ownStudentRows, ...ownStuClasses, ...ownClassReqs]),
    payments: computeRevisionHash([...ownPayments, ...ownReceipts]),
  }
}

async function fetchSettingsRevision(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase
    .from('school_settings')
    .select('id, school_name, teacher_name, default_currency, exchange_rate_khr, default_language, default_due_day, academic_year, updated_at')
    .eq('id', 'default')
    .maybeSingle()

  if (error) {
    if (isMissingSchemaError(error))
      return 'unmigrated'
    throw createError({ statusCode: 500, message: error.message })
  }

  return computeRevisionHash(data ? [data] : [])
}

export async function getLivePulse(
  supabase: SupabaseClient,
  role: UserRole,
  userId?: string,
): Promise<LivePulseDTO> {
  const isAdmin = role === 'admin'

  if (isAdmin) {
    const [announcements, documents, schedule, approvals, students, payments, classes, settings] = await Promise.all([
      fetchAnnouncementsRevision(supabase, true),
      fetchDocumentsRevision(supabase),
      fetchScheduleRevision(supabase),
      fetchApprovalsRevision(supabase),
      fetchStudentsRevision(supabase),
      fetchPaymentsRevision(supabase),
      fetchClassesRevision(supabase, true),
      fetchSettingsRevision(supabase),
    ])

    const revisions: Partial<Record<LiveTopic, string>> = {
      announcements,
      documents,
      schedule,
      approvals,
      students,
      payments,
      classes,
      settings,
    }

    return {
      role,
      revisions,
      serverTime: new Date().toISOString(),
    }
  }

  const [announcements, documents, schedule, classes, settings, selfRevisions] = await Promise.all([
    fetchAnnouncementsRevision(supabase, false),
    fetchDocumentsRevision(supabase),
    fetchScheduleRevision(supabase),
    fetchClassesRevision(supabase, false),
    fetchSettingsRevision(supabase),
    userId ? fetchStudentSelfRevisions(supabase, userId) : Promise.resolve(null),
  ])

  const revisions: Partial<Record<LiveTopic, string>> = {
    announcements,
    documents,
    schedule,
    classes,
    settings,
    ...(selfRevisions ? { students: selfRevisions.students, payments: selfRevisions.payments } : {}),
  }

  return {
    role,
    revisions,
    serverTime: new Date().toISOString(),
  }
}
