import type { SystemHealthDTO, SystemHealthTableCheckDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolvePayWayEndpoints } from '../utils/abaPayway'
import { resolvePayWayConfigFromRuntime } from './payway.service'

const MONITORED_TABLES: Array<{ table: string, migrationHint: string }> = [
  { table: 'app_users', migrationHint: '0001_init.sql' },
  { table: 'students', migrationHint: '0001_init.sql' },
  { table: 'payments', migrationHint: '0001_init.sql' },
  { table: 'announcements', migrationHint: '0001_init.sql' },
  { table: 'documents', migrationHint: '0001_init.sql' },
  { table: 'class_schedule', migrationHint: '0001_init.sql' },
  { table: 'classes', migrationHint: '0004_classes.sql' },
  { table: 'student_classes', migrationHint: '0013_student_classes.sql' },
  { table: 'receipts', migrationHint: '0007_payments_and_receipts.sql' },
  { table: 'school_settings', migrationHint: '0009_school_settings.sql' },
  { table: 'document_folders', migrationHint: '0011_document_folders_and_public.sql' },
  { table: 'class_enrollment_requests', migrationHint: '0012_class_enrollment_requests.sql' },
  { table: 'payway_transactions', migrationHint: '0014_payway_transactions.sql' },
  { table: 'timetable_events', migrationHint: '0015_timetable_events.sql' },
  { table: 'class_session_overrides', migrationHint: '0016_class_overrides_and_announcement_schedule.sql' },
  { table: 'payment_events', migrationHint: '0017_payway_cards_and_audit.sql' },
]

function isMissingTableError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

async function checkTableHealth(
  supabase: SupabaseClient,
  table: string,
  migrationHint: string,
): Promise<SystemHealthTableCheckDTO> {
  try {
    const { count, data, error } = await supabase
      .from(table)
      .select('id', { count: 'exact', head: true })

    if (error) {
      if (isMissingTableError(error)) {
        return {
          table,
          status: 'missing_migration',
          rowCount: null,
          migrationHint,
          errorMessage: error.message,
        }
      }
      // Composite-key tables like student_classes might not have an `id` column
      if (error.code === '42703' || /column .*id.* does not exist/i.test(error.message || '')) {
        const retry = await supabase.from(table).select('*', { count: 'exact', head: true })
        if (!retry.error) {
          return {
            table,
            status: 'ok',
            rowCount: retry.count ?? (Array.isArray(retry.data) ? retry.data.length : 0),
            migrationHint,
          }
        }
      }
      return {
        table,
        status: 'error',
        rowCount: null,
        migrationHint,
        errorMessage: error.message,
      }
    }

    return {
      table,
      status: 'ok',
      rowCount: count ?? (Array.isArray(data) ? data.length : 0),
      migrationHint,
    }
  }
  catch (err: any) {
    return {
      table,
      status: 'error',
      rowCount: null,
      migrationHint,
      errorMessage: err?.message || 'Unknown database error',
    }
  }
}

export async function getSystemHealth(
  supabase: SupabaseClient,
  runtimeCfg: Record<string, unknown> = {},
): Promise<SystemHealthDTO> {
  const checkedAt = new Date().toISOString()

  const tables = await Promise.all(
    MONITORED_TABLES.map(item => checkTableHealth(supabase, item.table, item.migrationHint)),
  )

  const missingMigrations = [...new Set(
    tables
      .filter(t => t.status === 'missing_migration' && t.migrationHint)
      .map(t => t.migrationHint!),
  )]

  // Storage check
  let storageOk = true
  let storageError: string | null = null
  try {
    const { error } = await supabase.storage.from('documents').list('', { limit: 1 })
    if (error) {
      storageOk = false
      storageError = error.message
    }
  }
  catch (err: any) {
    storageOk = false
    storageError = err?.message || 'Storage unreachable'
  }

  // Integrations check (booleans & mode only — never secrets)
  const telegramBotConfigured = Boolean(String(runtimeCfg.telegramBotToken ?? '').trim())
  const paywayCfg = resolvePayWayConfigFromRuntime(runtimeCfg as Record<string, unknown>)
  const paywayConfigured = Boolean(paywayCfg)
  const paywayMode: 'sandbox' | 'live' | 'disabled' = !paywayCfg
    ? 'disabled'
    : resolvePayWayEndpoints(paywayCfg.apiUrl, paywayCfg.paywayEnv).isSandbox
      ? 'sandbox'
      : 'live'
  const appUrl = String(runtimeCfg.appUrl ?? '').trim()

  // Data integrity checks
  let unassignedActiveStudents = 0
  try {
    const { data: activeStuRows } = await supabase
      .from('students')
      .select('id, class_id')
      .eq('active', true)

    const { data: linkRows, error: linkErr } = await supabase
      .from('student_classes')
      .select('student_id')

    const linkedIds = new Set<string>(
      !linkErr && Array.isArray(linkRows)
        ? linkRows.map(r => (r as { student_id?: string }).student_id).filter((id): id is string => Boolean(id))
        : [],
    )

    for (const s of (activeStuRows ?? []) as Array<{ id: string, class_id?: string | null }>) {
      if (!s.class_id && !linkedIds.has(s.id))
        unassignedActiveStudents++
    }
  }
  catch {
    unassignedActiveStudents = 0
  }

  const stuckPayWayTransactions: SystemHealthDTO['integrity']['stuckPayWayTransactions'] = []
  const paywayTableHealthy = tables.find(t => t.table === 'payway_transactions')?.status === 'ok'
  if (paywayTableHealthy) {
    try {
      const { data: pwRows } = await supabase
        .from('payway_transactions')
        .select('tran_id, status, settled_at, created_at, expires_at')
        .in('status', ['approved', 'pending'])
        .order('created_at', { ascending: false })
        .limit(50)

      const nowMs = Date.now()
      for (const row of (pwRows ?? []) as Array<Record<string, any>>) {
        const isApprovedUnsettled = row.status === 'approved' && !row.settled_at
        const expiresMs = row.expires_at ? new Date(row.expires_at).getTime() : Number.NaN
        const isStalePending = row.status === 'pending' && Number.isFinite(expiresMs) && nowMs - expiresMs > 30 * 60 * 1000
        if (isApprovedUnsettled || isStalePending) {
          stuckPayWayTransactions.push({
            tranId: String(row.tran_id || ''),
            status: String(row.status || ''),
            createdAt: String(row.created_at || ''),
            expiresAt: String(row.expires_at || ''),
          })
        }
      }
    }
    catch {
      // Ignore query failures
    }
  }

  // Backup age
  let lastBackupAt: string | null = null
  let daysSinceBackup: number | null = null
  try {
    const { data: settingsRow } = await supabase
      .from('school_settings')
      .select('last_backup_at')
      .eq('id', 'default')
      .maybeSingle()
    if (settingsRow?.last_backup_at) {
      lastBackupAt = String(settingsRow.last_backup_at)
      const diffMs = Date.now() - new Date(lastBackupAt).getTime()
      if (Number.isFinite(diffMs) && diffMs >= 0) {
        daysSinceBackup = Math.floor(diffMs / (24 * 60 * 60 * 1000))
      }
    }
  }
  catch {
    lastBackupAt = null
  }

  const hasTableError = tables.some(t => t.status === 'error')
  const hasCoreTableMissing = tables.some(t => t.status === 'missing_migration')
  const overallStatus: SystemHealthDTO['overallStatus'] = (hasTableError || !storageOk)
    ? 'degraded'
    : (hasCoreTableMissing || stuckPayWayTransactions.length > 0 || !lastBackupAt || (daysSinceBackup !== null && daysSinceBackup > 7))
        ? 'warning'
        : 'healthy'

  return {
    checkedAt,
    overallStatus,
    tables,
    missingMigrations,
    storage: {
      bucket: 'documents',
      ok: storageOk,
      errorMessage: storageError,
    },
    integrations: {
      telegramBotConfigured,
      paywayConfigured,
      paywayMode,
      appUrl,
    },
    integrity: {
      unassignedActiveStudents,
      stuckPayWayTransactions,
    },
    backup: {
      lastBackupAt,
      daysSinceBackup,
    },
  }
}
