import type { UpdateSchoolSettingsInput } from '#shared/schemas/settings'
import type {
  AppCurrency,
  AppLocale,
  PaymentMethod,
  PublicSchoolBrandingDTO,
  SchoolSettingsDTO,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

const SETTINGS_MIGRATION_HINT = 'School settings table is not set up yet. Please run supabase/migrations/0009_school_settings.sql in Supabase SQL Editor first.'
const MAX_ASSET_BYTES = 2 * 1024 * 1024 // 2 MB
const ALLOWED_IMAGE_MIME = new Map<string, string>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
])

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettingsDTO = {
  id: 'default',
  school_name: 'Class Manager',
  teacher_name: null,
  logo_storage_path: null,
  logo_url: null,
  payment_qr_path: null,
  payment_qr_url: null,
  default_currency: 'USD',
  exchange_rate_khr: 4100,
  default_language: 'en',
  default_due_day: 5,
  payment_methods: ['cash', 'bank_transfer', 'khqr'],
  academic_year: '2026-2027',
  last_backup_at: null,
  updated_at: new Date(0).toISOString(),
}

function isMissingSettingsSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

async function createAssetSignedUrl(supabase: SupabaseClient, path: string | null | undefined): Promise<string | null> {
  if (!path)
    return null
  const { data, error } = await supabase.storage
    .from('documents')
    .createSignedUrl(path, 3600)
  if (error || !data?.signedUrl)
    return null
  return data.signedUrl
}

function normalizeSettingsRow(row: Record<string, any>): SchoolSettingsDTO {
  const methods = Array.isArray(row.payment_methods) && row.payment_methods.length > 0
    ? (row.payment_methods as PaymentMethod[])
    : DEFAULT_SCHOOL_SETTINGS.payment_methods

  const exchangeRate = Number(row.exchange_rate_khr)
  const dueDay = Number(row.default_due_day)

  return {
    id: 'default',
    school_name: String(row.school_name || 'Class Manager'),
    teacher_name: row.teacher_name ?? null,
    logo_storage_path: row.logo_storage_path ?? null,
    logo_url: row.logo_url ?? null,
    payment_qr_path: row.payment_qr_path ?? null,
    payment_qr_url: row.payment_qr_url ?? null,
    default_currency: (row.default_currency === 'KHR' ? 'KHR' : 'USD') as AppCurrency,
    exchange_rate_khr: Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 4100,
    default_language: (row.default_language === 'km' ? 'km' : 'en') as AppLocale,
    default_due_day: Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 28 ? dueDay : 5,
    payment_methods: methods,
    academic_year: String(row.academic_year || '2026-2027'),
    last_backup_at: row.last_backup_at ?? null,
    updated_at: row.updated_at ?? new Date().toISOString(),
  }
}

export async function getSchoolSettings(supabase: SupabaseClient): Promise<SchoolSettingsDTO> {
  const { data, error } = await supabase
    .from('school_settings')
    .select('id, school_name, teacher_name, logo_storage_path, logo_url, payment_qr_path, payment_qr_url, default_currency, exchange_rate_khr, default_language, default_due_day, payment_methods, academic_year, last_backup_at, updated_at')
    .eq('id', 'default')
    .maybeSingle()

  if (error) {
    if (isMissingSettingsSchemaError(error)) {
      return { ...DEFAULT_SCHOOL_SETTINGS }
    }
    throw createError({ statusCode: 500, message: error.message })
  }

  if (!data) {
    return { ...DEFAULT_SCHOOL_SETTINGS }
  }

  const normalized = normalizeSettingsRow(data)
  const [signedLogo, signedQr] = await Promise.all([
    createAssetSignedUrl(supabase, normalized.logo_storage_path),
    createAssetSignedUrl(supabase, normalized.payment_qr_path),
  ])

  return {
    ...normalized,
    logo_url: signedLogo ?? normalized.logo_url,
    payment_qr_url: signedQr ?? normalized.payment_qr_url,
  }
}

export async function getPublicSchoolBranding(supabase: SupabaseClient): Promise<PublicSchoolBrandingDTO> {
  const settings = await getSchoolSettings(supabase)
  return {
    school_name: settings.school_name,
    default_language: settings.default_language,
    logo_url: settings.logo_url,
  }
}

export async function updateSchoolSettings(
  supabase: SupabaseClient,
  input: UpdateSchoolSettingsInput,
): Promise<SchoolSettingsDTO> {
  const updateFields: Record<string, unknown> = {
    id: 'default',
    updated_at: new Date().toISOString(),
  }

  if (input.school_name !== undefined)
    updateFields.school_name = input.school_name
  if (input.teacher_name !== undefined)
    updateFields.teacher_name = input.teacher_name || null
  if (input.default_currency !== undefined)
    updateFields.default_currency = input.default_currency
  if (input.exchange_rate_khr !== undefined)
    updateFields.exchange_rate_khr = input.exchange_rate_khr
  if (input.default_language !== undefined)
    updateFields.default_language = input.default_language
  if (input.default_due_day !== undefined)
    updateFields.default_due_day = input.default_due_day
  if (input.payment_methods !== undefined)
    updateFields.payment_methods = [...new Set(input.payment_methods)]
  if (input.academic_year !== undefined)
    updateFields.academic_year = input.academic_year

  const { error } = await supabase
    .from('school_settings')
    .upsert(updateFields, { onConflict: 'id' })

  if (error) {
    if (isMissingSettingsSchemaError(error)) {
      throw createError({ statusCode: 400, message: SETTINGS_MIGRATION_HINT })
    }
    throw createError({ statusCode: 500, message: error.message })
  }

  return getSchoolSettings(supabase)
}

export async function uploadSchoolAsset(
  supabase: SupabaseClient,
  kind: 'logo' | 'khqr',
  params: { filename: string, reportedMime: string, data: Uint8Array },
): Promise<SchoolSettingsDTO> {
  if (params.data.byteLength === 0) {
    throw createError({ statusCode: 400, message: 'Uploaded image is empty' })
  }
  if (params.data.byteLength > MAX_ASSET_BYTES) {
    throw createError({ statusCode: 413, message: 'Image exceeds the 2 MB limit' })
  }

  const mime = params.reportedMime.toLowerCase()
  let ext = ALLOWED_IMAGE_MIME.get(mime)
  if (!ext) {
    const rawExt = params.filename.split('.').pop()?.toLowerCase() || ''
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(rawExt)) {
      ext = rawExt === 'jpeg' ? 'jpg' : rawExt
    }
  }
  if (!ext) {
    throw createError({ statusCode: 400, message: 'Unsupported image type. Use PNG, JPG, WEBP, or GIF.' })
  }

  const contentType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
  const existing = await getSchoolSettings(supabase)
  const previousPath = kind === 'logo' ? existing.logo_storage_path : existing.payment_qr_path
  const storagePath = `branding/${kind}-${crypto.randomUUID()}.${ext}`

  const { error: uploadError } = await supabase.storage
    .from('documents')
    .upload(storagePath, params.data, { contentType, upsert: false })

  if (uploadError) {
    throw createError({ statusCode: 500, message: `Image upload failed: ${uploadError.message}` })
  }

  const patchFields: Record<string, unknown> = {
    id: 'default',
    updated_at: new Date().toISOString(),
  }
  if (kind === 'logo') {
    patchFields.logo_storage_path = storagePath
  }
  else {
    patchFields.payment_qr_path = storagePath
  }

  const { error: dbError } = await supabase
    .from('school_settings')
    .upsert(patchFields, { onConflict: 'id' })

  if (dbError) {
    await supabase.storage.from('documents').remove([storagePath]).catch(() => {})
    if (isMissingSettingsSchemaError(dbError)) {
      throw createError({ statusCode: 400, message: SETTINGS_MIGRATION_HINT })
    }
    throw createError({ statusCode: 500, message: dbError.message })
  }

  if (previousPath && previousPath !== storagePath) {
    await supabase.storage.from('documents').remove([previousPath]).catch(() => {})
  }

  return getSchoolSettings(supabase)
}

async function safeSelectAll(supabase: SupabaseClient, table: string): Promise<Array<Record<string, any>>> {
  const { data, error } = await supabase.from(table).select('*')
  if (error) {
    if (isMissingSettingsSchemaError(error))
      return []
    throw createError({ statusCode: 500, message: `Backup failed on ${table}: ${error.message}` })
  }
  return data ?? []
}

export async function exportFullBackup(supabase: SupabaseClient) {
  const exportedAt = new Date().toISOString()
  const [
    school_settings,
    app_users,
    classes,
    students,
    payments,
    receipts,
    class_sessions,
    attendance,
    documents,
    announcements,
    class_schedule,
  ] = await Promise.all([
    safeSelectAll(supabase, 'school_settings'),
    safeSelectAll(supabase, 'app_users'),
    safeSelectAll(supabase, 'classes'),
    safeSelectAll(supabase, 'students'),
    safeSelectAll(supabase, 'payments'),
    safeSelectAll(supabase, 'receipts'),
    safeSelectAll(supabase, 'class_sessions'),
    safeSelectAll(supabase, 'attendance'),
    safeSelectAll(supabase, 'documents'),
    safeSelectAll(supabase, 'announcements'),
    safeSelectAll(supabase, 'class_schedule'),
  ])

  await supabase
    .from('school_settings')
    .upsert({ id: 'default', last_backup_at: exportedAt, updated_at: exportedAt }, { onConflict: 'id' })
    .then(() => {}, () => {})

  return {
    exportedAt,
    version: 1,
    tables: {
      school_settings,
      app_users,
      classes,
      students,
      payments,
      receipts,
      class_sessions,
      attendance,
      documents,
      announcements,
      class_schedule,
    },
  }
}
