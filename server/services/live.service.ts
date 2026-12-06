import type { LivePulseDTO, LiveTopic, UserRole } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'
import { computeRevisionHash } from '../utils/liveHash'

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

async function fetchAnnouncementsRevision(supabase: SupabaseClient, includeDrafts: boolean): Promise<string> {
  let query = supabase
    .from('announcements')
    .select('id, title, body, pinned, published, created_at')
    .order('created_at', { ascending: false })

  if (!includeDrafts)
    query = query.eq('published', true)

  const { data, error } = await query
  if (error)
    throw createError({ statusCode: 500, message: error.message })

  return computeRevisionHash(data ?? [])
}

async function fetchDocumentsRevision(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase
    .from('documents')
    .select('id, title, description, created_at')
    .order('created_at', { ascending: false })

  if (error)
    throw createError({ statusCode: 500, message: error.message })

  return computeRevisionHash(data ?? [])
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
  const { data, error } = await supabase
    .from('app_users')
    .select('id, name, username, role, status, approved_at, created_at')
    .order('created_at', { ascending: false })

  if (error)
    throw createError({ statusCode: 500, message: error.message })

  return computeRevisionHash(data ?? [])
}

async function fetchStudentsRevision(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase
    .from('students')
    .select('id, full_name, contact, active, app_user_id')
    .order('id', { ascending: true })

  if (error)
    throw createError({ statusCode: 500, message: error.message })

  return computeRevisionHash(data ?? [])
}

async function fetchPaymentsRevision(supabase: SupabaseClient): Promise<string> {
  const primary = await supabase
    .from('payments')
    .select('id, student_id, period, amount, paid_amount, status, paid_at, note')
    .order('period', { ascending: false })

  if (isMissingColumnError(primary.error)) {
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

export async function getLivePulse(supabase: SupabaseClient, role: UserRole): Promise<LivePulseDTO> {
  const isAdmin = role === 'admin'

  if (isAdmin) {
    const [announcements, documents, schedule, approvals, students, payments] = await Promise.all([
      fetchAnnouncementsRevision(supabase, true),
      fetchDocumentsRevision(supabase),
      fetchScheduleRevision(supabase),
      fetchApprovalsRevision(supabase),
      fetchStudentsRevision(supabase),
      fetchPaymentsRevision(supabase),
    ])

    const revisions: Partial<Record<LiveTopic, string>> = {
      announcements,
      documents,
      schedule,
      approvals,
      students,
      payments,
    }

    return {
      role,
      revisions,
      serverTime: new Date().toISOString(),
    }
  }

  const [announcements, documents, schedule] = await Promise.all([
    fetchAnnouncementsRevision(supabase, false),
    fetchDocumentsRevision(supabase),
    fetchScheduleRevision(supabase),
  ])

  const revisions: Partial<Record<LiveTopic, string>> = {
    announcements,
    documents,
    schedule,
  }

  return {
    role,
    revisions,
    serverTime: new Date().toISOString(),
  }
}
