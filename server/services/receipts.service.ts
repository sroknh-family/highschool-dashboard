import type { ReceiptDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatReceiptNumber, roundCurrency } from '#shared/utils/tuition'
import { createError } from 'h3'
import { getSchoolSettings } from './settings.service'

function isMissingReceiptsSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function normalizeReceiptRow(row: Record<string, any>, referenceNo: string | null = null): ReceiptDTO {
  return {
    id: row.id,
    receipt_number: row.receipt_number,
    payment_id: row.payment_id,
    student_id: row.student_id,
    student_name_snapshot: row.student_name_snapshot,
    student_code_snapshot: row.student_code_snapshot ?? null,
    class_name_snapshot: row.class_name_snapshot ?? null,
    period: row.period,
    amount_paid: roundCurrency(Number(row.amount_paid) || 0),
    remaining_balance: roundCurrency(Number(row.remaining_balance) || 0),
    currency: row.currency || 'USD',
    payment_method: row.payment_method || 'cash',
    reference_no: row.reference_no ?? referenceNo ?? null,
    payment_date: row.payment_date || row.created_at,
    school_name_snapshot: row.school_name_snapshot || 'Class Manager',
    issued_by_name: row.issued_by_name || 'Admin',
    note: row.note ?? null,
    created_at: row.created_at,
  }
}

async function fetchPaymentReferenceMap(
  supabase: SupabaseClient,
  paymentIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const uniqueIds = [...new Set(paymentIds.filter(Boolean))]
  if (uniqueIds.length === 0)
    return map

  const CHUNK_SIZE = 100
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE)
    try {
      const { data, error } = await supabase
        .from('payments')
        .select('id, reference_no')
        .in('id', chunk)
      if (error || !data)
        return map
      for (const row of data as Array<{ id?: string, reference_no?: string | null }>) {
        if (row.id && row.reference_no)
          map.set(row.id, row.reference_no)
      }
    }
    catch {
      return map
    }
  }
  return map
}

export async function generateNextReceiptNumber(supabase: SupabaseClient, month: string): Promise<string> {
  const prefix = `RCP-${month.replace('-', '').slice(0, 6)}-`
  const baseQuery = supabase
    .from('receipts')
    .select('receipt_number') as any
  const filteredQuery = typeof baseQuery.like === 'function'
    ? baseQuery.like('receipt_number', `${prefix}%`)
    : baseQuery

  const { data, error } = await filteredQuery.order('created_at', { ascending: false })

  if (error) {
    if (isMissingReceiptsSchemaError(error))
      return formatReceiptNumber(month, 1)
    throw createError({ statusCode: 500, message: error.message })
  }

  let maxSeq = 0
  for (const row of data ?? []) {
    const num = String((row as { receipt_number?: string }).receipt_number || '')
    if (!num.startsWith(prefix))
      continue
    const suffix = Number(num.slice(prefix.length))
    if (Number.isInteger(suffix) && suffix > maxSeq) {
      maxSeq = suffix
    }
  }
  return formatReceiptNumber(month, maxSeq + 1)
}

export async function createReceiptForPayment(
  supabase: SupabaseClient,
  params: {
    paymentId: string
    studentId: string
    studentName: string
    studentCode?: string | null
    className?: string | null
    period: string
    amountPaid: number
    remainingBalance: number
    currency: string
    paymentMethod: string
    paymentDate: string
    issuedByName: string
    note?: string | null
  },
): Promise<ReceiptDTO | null> {
  const month = params.period.slice(0, 7)
  const settings = await getSchoolSettings(supabase)

  for (let attempt = 0; attempt < 4; attempt++) {
    const receiptNumber = await generateNextReceiptNumber(supabase, month)
    const { data, error } = await supabase
      .from('receipts')
      .insert({
        receipt_number: receiptNumber,
        payment_id: params.paymentId,
        student_id: params.studentId,
        student_name_snapshot: params.studentName,
        student_code_snapshot: params.studentCode ?? null,
        class_name_snapshot: params.className ?? null,
        period: params.period,
        amount_paid: roundCurrency(params.amountPaid),
        remaining_balance: roundCurrency(params.remainingBalance),
        currency: params.currency || 'USD',
        payment_method: params.paymentMethod || 'cash',
        payment_date: params.paymentDate,
        school_name_snapshot: settings.school_name || 'Class Manager',
        issued_by_name: params.issuedByName || settings.teacher_name || 'Admin',
        note: params.note ?? null,
      })
      .select('*')
      .single()

    if (error) {
      if (isMissingReceiptsSchemaError(error))
        return null
      if (error.code === '23505' && attempt < 3)
        continue
      throw createError({ statusCode: 500, message: error.message })
    }

    return data ? normalizeReceiptRow(data) : null
  }

  return null
}

export async function getReceiptById(
  supabase: SupabaseClient,
  receiptId: string,
  opts: { studentAppUserId?: string } = {},
): Promise<ReceiptDTO> {
  const { data, error } = await supabase
    .from('receipts')
    .select('*')
    .eq('id', receiptId)
    .maybeSingle()

  if (error) {
    if (isMissingReceiptsSchemaError(error))
      throw createError({ statusCode: 404, message: 'Receipt not found' })
    throw createError({ statusCode: 500, message: error.message })
  }

  if (!data) {
    throw createError({ statusCode: 404, message: 'Receipt not found' })
  }

  if (opts.studentAppUserId) {
    const { data: studentRow, error: stuError } = await supabase
      .from('students')
      .select('id, app_user_id')
      .eq('id', data.student_id)
      .maybeSingle()

    if (stuError)
      throw createError({ statusCode: 500, message: stuError.message })
    if (!studentRow || studentRow.app_user_id !== opts.studentAppUserId) {
      throw createError({ statusCode: 403, message: 'You can only view your own receipts.' })
    }
  }

  const refMap = data.payment_id
    ? await fetchPaymentReferenceMap(supabase, [data.payment_id])
    : new Map<string, string>()

  return normalizeReceiptRow(data, data.payment_id ? (refMap.get(data.payment_id) ?? null) : null)
}

export async function listReceiptsByStudent(
  supabase: SupabaseClient,
  studentId: string,
): Promise<ReceiptDTO[]> {
  const { data, error } = await supabase
    .from('receipts')
    .select('*')
    .eq('student_id', studentId)
    .order('payment_date', { ascending: false })

  if (error) {
    if (isMissingReceiptsSchemaError(error))
      return []
    throw createError({ statusCode: 500, message: error.message })
  }

  const rows = data ?? []
  const refMap = await fetchPaymentReferenceMap(
    supabase,
    rows.map(r => r.payment_id).filter((id): id is string => Boolean(id)),
  )

  return rows.map(row => normalizeReceiptRow(row, row.payment_id ? (refMap.get(row.payment_id) ?? null) : null))
}

export async function listLatestReceiptsByPaymentIds(
  supabase: SupabaseClient,
  paymentIds: string[],
): Promise<Map<string, ReceiptDTO>> {
  const map = new Map<string, ReceiptDTO>()
  const uniqueIds = [...new Set(paymentIds.filter(Boolean))]
  if (uniqueIds.length === 0)
    return map

  const CHUNK_SIZE = 100
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE)
    const { data, error } = await supabase
      .from('receipts')
      .select('*')
      .in('payment_id', chunk)
      .order('created_at', { ascending: false })

    if (error) {
      if (isMissingReceiptsSchemaError(error))
        return map
      throw createError({ statusCode: 500, message: error.message })
    }

    const rows = data ?? []
    const refMap = await fetchPaymentReferenceMap(
      supabase,
      rows.map(r => r.payment_id).filter((id): id is string => Boolean(id)),
    )

    for (const row of rows) {
      const normalized = normalizeReceiptRow(row, row.payment_id ? (refMap.get(row.payment_id) ?? null) : null)
      if (!map.has(normalized.payment_id)) {
        map.set(normalized.payment_id, normalized)
      }
    }
  }
  return map
}
