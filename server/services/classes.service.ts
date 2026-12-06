import type { CreateClassInput, UpdateClassInput } from '#shared/schemas/classes'
import type { ClassDTO, ClassSummaryDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

interface ClassRow {
  id: string
  subject: string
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

export function isMissingClassesSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function normalizeClassRow(row: ClassRow, documentCount = 0): ClassDTO {
  const numericPrice = Number(row.price)
  return {
    id: row.id,
    subject: row.subject,
    teacher_name: row.teacher_name,
    schedule_time: row.schedule_time,
    price: Number.isFinite(numericPrice) ? numericPrice : 0,
    currency: row.currency || 'USD',
    description: row.description ?? null,
    active: Boolean(row.active),
    documentCount,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function listClassSummariesMap(supabase: SupabaseClient): Promise<Map<string, ClassSummaryDTO>> {
  const { data, error } = await supabase
    .from('classes')
    .select('id, subject, teacher_name, schedule_time, price, currency')

  if (error) {
    if (isMissingClassesSchemaError(error))
      return new Map()
    throw createError({ statusCode: 500, message: error.message })
  }

  const map = new Map<string, ClassSummaryDTO>()
  for (const row of data ?? []) {
    const price = Number(row.price)
    map.set(row.id, {
      id: row.id,
      subject: row.subject,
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
  opts: { activeOnly?: boolean, q?: string } = {},
): Promise<ClassDTO[]> {
  let classesQuery = supabase
    .from('classes')
    .select('id, subject, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
    .order('active', { ascending: false })
    .order('created_at', { ascending: false })

  if (opts.activeOnly)
    classesQuery = classesQuery.eq('active', true)

  const [classesRes, docsRes] = await Promise.all([
    classesQuery,
    supabase.from('documents').select('id, class_id'),
  ])

  if (classesRes.error) {
    if (isMissingClassesSchemaError(classesRes.error))
      return []
    throw createError({ statusCode: 500, message: classesRes.error.message })
  }

  const docCounts = new Map<string, number>()
  if (!docsRes.error) {
    for (const doc of docsRes.data ?? []) {
      const cid = (doc as { class_id?: string | null }).class_id
      if (cid) {
        docCounts.set(cid, (docCounts.get(cid) ?? 0) + 1)
      }
    }
  }
  else if (!isMissingClassesSchemaError(docsRes.error)) {
    throw createError({ statusCode: 500, message: docsRes.error.message })
  }

  let items = (classesRes.data ?? []).map(row => normalizeClassRow(row as ClassRow, docCounts.get(row.id) ?? 0))

  const q = String(opts.q || '').trim().toLowerCase()
  if (q) {
    items = items.filter(c =>
      c.subject.toLowerCase().includes(q)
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
      teacher_name: input.teacher_name,
      schedule_time: input.schedule_time,
      price: input.price,
      currency: input.currency || 'USD',
      description: input.description || null,
      active: input.active ?? true,
    })
    .select('id, subject, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
    .single()

  if (error) {
    if (isMissingClassesSchemaError(error)) {
      throw createError({ statusCode: 400, message: MIGRATION_HINT })
    }
    throw createError({ statusCode: 500, message: error.message })
  }

  return normalizeClassRow(data as ClassRow, 0)
}

export async function updateClass(
  supabase: SupabaseClient,
  id: string,
  input: UpdateClassInput,
): Promise<ClassDTO> {
  const updateFields: Record<string, unknown> = {}
  if (input.subject !== undefined)
    updateFields.subject = input.subject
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
    .select('id, subject, teacher_name, schedule_time, price, currency, description, active, created_at, updated_at')
    .maybeSingle()

  if (error) {
    if (isMissingClassesSchemaError(error)) {
      throw createError({ statusCode: 400, message: MIGRATION_HINT })
    }
    throw createError({ statusCode: 500, message: error.message })
  }
  if (!data) {
    throw createError({ statusCode: 404, message: 'Class not found' })
  }

  const docsRes = await supabase
    .from('documents')
    .select('id', { count: 'exact', head: true })
    .eq('class_id', id)

  const docCount = !docsRes.error ? (docsRes.count ?? 0) : 0
  return normalizeClassRow(data as ClassRow, docCount)
}

export async function deleteClass(supabase: SupabaseClient, id: string) {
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

  return { ok: true }
}
