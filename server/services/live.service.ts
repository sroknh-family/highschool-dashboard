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

async function fetchAnnouncementsRevision(supabase: SupabaseClient, includeDrafts: boolean): Promise<string> {
  let primaryQuery = supabase
    .from('announcements')
    .select('id, title, body, category, class_id, pinned, published, created_at')
    .order('created_at', { ascending: false })

  if (!includeDrafts)
    primaryQuery = primaryQuery.eq('published', true)

  const primary = await primaryQuery
  if (isMissingSchemaError(primary.error)) {
    let fallbackQuery = supabase
      .from('announcements')
      .select('id, title, body, pinned, published, created_at')
      .order('created_at', { ascending: false })

    if (!includeDrafts)
      fallbackQuery = fallbackQuery.eq('published', true)

    const fallback = await fallbackQuery
    if (fallback.error)
      throw createError({ statusCode: 500, message: fallback.error.message })

    return computeRevisionHash(fallback.data ?? [])
  }

  if (primary.error)
    throw createError({ statusCode: 500, message: primary.error.message })

  return computeRevisionHash(primary.data ?? [])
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

async function fetchClassesRevision(supabase: SupabaseClient, includeInactive: boolean): Promise<string> {
  let query = supabase
    .from('classes')
    .select('id, subject, grade, group_name, teacher_name, schedule_time, price, currency, active, updated_at')
    .order('created_at', { ascending: false })

  if (!includeInactive)
    query = query.eq('active', true)

  const [{ data, error }, classReqRows, stuClassRows] = await Promise.all([
    query,
    fetchClassRequestsRevisionRows(supabase, 'id, status, updated_at'),
    fetchStudentClassesRevisionRows(supabase),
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
      return computeRevisionHash([...(fallback.data ?? []), ...classReqRows, ...stuClassRows])
    }
    throw createError({ statusCode: 500, message: error.message })
  }

  return computeRevisionHash([...(data ?? []), ...classReqRows, ...stuClassRows])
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
    .select('id, student_id, period, amount, paid_amount, status, paid_at, note')
    .order('period', { ascending: false })

  if (isMissingSchemaError(primary.error)) {
    const fallback = await supabase
      .from('payments')
      .select('id, student_id, period, amount, status, paid_at, note')
      .order('period', { ascending: false })

    if (fallback.error)
      throw createError({ statusCode: 500, message: fallback.error.message })

    return computeRevisionHash(fallback.data ?? [])
  }

  if (primary.error)
    throw createError({ statusCode: 500, message: primary.error.message })

  return computeRevisionHash(primary.data ?? [])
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

export async function getLivePulse(supabase: SupabaseClient, role: UserRole): Promise<LivePulseDTO> {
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

  const [announcements, documents, schedule, classes, settings] = await Promise.all([
    fetchAnnouncementsRevision(supabase, false),
    fetchDocumentsRevision(supabase),
    fetchScheduleRevision(supabase),
    fetchClassesRevision(supabase, false),
    fetchSettingsRevision(supabase),
  ])

  const revisions: Partial<Record<LiveTopic, string>> = {
    announcements,
    documents,
    schedule,
    classes,
    settings,
  }

  return {
    role,
    revisions,
    serverTime: new Date().toISOString(),
  }
}
