import type { CreatePayWayCheckoutInput } from '#shared/schemas/payway'
import type {
  PaymentStatus,
  PayWayCardCheckoutDTO,
  PayWayCheckoutDTO,
  PayWayStatusDTO,
  PayWayTransactionStatus,
  PayWayVerifyResultDTO,
  ReceiptDTO,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { H3Event } from 'h3'
import type { AbaPayWayConfig, PayWayPurchaseItem } from '../utils/abaPayway'
import { formatClassDisplayName } from '#shared/constants/content'
import { resolvePaymentState } from '#shared/schemas/payments'
import { normalizeClassCurrency } from '#shared/utils/classUtils'
import { calculateEffectiveTuition, roundCurrency, sumClassesTuition } from '#shared/utils/tuition'
import { createError } from 'h3'
import {
  buildPayWayCardPopupFields,
  checkPayWayTransaction,
  extractMaskedPayerLast4,
  generatePayWayTranId,
  normalizePayWayInvoiceCurrency,
  requestPayWayPurchase,
  resolvePayWayEndpoints,
} from '../utils/abaPayway'
import { normalizeAppUrl } from '../utils/authGuard'
import { upsertPayment } from './payments.service'
import { getReceiptById } from './receipts.service'
import { getSchoolSettings } from './settings.service'
import { getStudentPortalMe } from './studentPortal.service'
import { getStudentDetail } from './students.service'

const PAYWAY_MIGRATION_HINT = 'ABA PayWay transactions table is not set up yet. Please run supabase/migrations/0014_payway_transactions.sql in Supabase SQL Editor first.'
const PAYWAY_LIFETIME_MINUTES = 15

interface RawPayWayTxRow {
  id: string
  tran_id: string
  student_id: string
  app_user_id: string
  teacher_id?: string | null
  class_id?: string | null
  billing_month?: string | null
  expected_amount?: number | string | null
  method?: 'card' | 'khqr' | null
  provider?: string | null
  payer_masked?: string | null
  created_by?: string | null
  payment_id: string | null
  receipt_id: string | null
  period: string
  invoice_amount: number | string
  invoice_currency: string
  charged_amount: number | string
  charged_currency: string
  payment_option: string
  status: PayWayTransactionStatus
  apv: string | null
  bank_ref: string | null
  payer_account: string | null
  payment_type: string | null
  qr_string: string | null
  qr_image: string | null
  abapay_deeplink: string | null
  expires_at: string
  paid_at: string | null
  settled_at: string | null
  created_at: string
  updated_at: string
}

export interface PayWaySettlementNotification {
  appUserId: string
  studentName: string
  month: string
  invoiceAmount: number
  invoiceCurrency: string
  apv: string | null
  receiptNumber: string | null
}

function isMissingPayWayTableError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42P01'
    || err.code === 'PGRST205'
    || /payway_transactions|does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function isMissingPayWayColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /column .* does not exist|could not find the .* column/i.test(err.message || '')
}

function readProcessEnv(name: string): string {
  try {
    const proc = Reflect.get(globalThis, 'process') as { env?: Record<string, unknown> } | undefined
    if (proc?.env && typeof proc.env[name] === 'string')
      return String(proc.env[name]).trim()
  }
  catch {
    // Edge runtime without Node process
  }
  return ''
}

export function resolvePayWayConfigFromRuntime(
  config: Record<string, unknown>,
  event?: H3Event,
): AbaPayWayConfig | null {
  const cfEnv = ((event?.context as Record<string, any> | undefined)?.cloudflare?.env ?? {}) as Record<string, unknown>

  const merchantId = String(
    config.paywayMerchantId
    || cfEnv.PAYWAY_MERCHANT_ID
    || readProcessEnv('PAYWAY_MERCHANT_ID')
    || config.abaPaywayMerchantId
    || cfEnv.NUXT_ABA_PAYWAY_MERCHANT_ID
    || readProcessEnv('NUXT_ABA_PAYWAY_MERCHANT_ID')
    || '',
  ).trim()

  const apiKey = String(
    config.paywayApiKey
    || cfEnv.PAYWAY_API_KEY
    || readProcessEnv('PAYWAY_API_KEY')
    || config.abaPaywayApiKey
    || cfEnv.NUXT_ABA_PAYWAY_API_KEY
    || readProcessEnv('NUXT_ABA_PAYWAY_API_KEY')
    || '',
  ).trim()

  if (!merchantId || !apiKey)
    return null

  const paywayEnv = String(
    config.paywayEnv
    || cfEnv.PAYWAY_ENV
    || readProcessEnv('PAYWAY_ENV')
    || '',
  ).trim()

  const apiUrl = String(
    config.abaPaywayApiUrl
    || cfEnv.NUXT_ABA_PAYWAY_API_URL
    || readProcessEnv('NUXT_ABA_PAYWAY_API_URL')
    || '',
  ).trim()

  return {
    merchantId,
    apiKey,
    apiUrl,
    paywayEnv,
    appUrl: normalizeAppUrl(config.appUrl),
  }
}

type PaymentAuditEventType = 'created' | 'callback_received' | 'verified' | 'marked_paid' | 'rejected_mismatch' | 'failed' | 'cancelled' | 'expired'

export async function logPaymentEvent(
  supabase: SupabaseClient,
  params: {
    paymentId: string
    teacherId?: string | null
    studentId: string
    event: PaymentAuditEventType
    detail?: Record<string, unknown> | null
  },
): Promise<void> {
  try {
    await supabase
      .from('payment_events')
      .insert({
        payment_id: params.paymentId,
        teacher_id: params.teacherId ?? null,
        student_id: params.studentId,
        event: params.event,
        detail: params.detail ?? null,
      })
  }
  catch {
    // Non-fatal in case migration 0017 has not been applied yet or mock table is omitted
  }
}

function resolvePhnomPenhCurrentMonth(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Phnom_Penh',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date()).slice(0, 7)
  }
  catch {
    return new Date().toISOString().slice(0, 7)
  }
}

function splitFullName(fullName: string): { firstname: string, lastname: string } {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0)
    return { firstname: 'Student', lastname: 'Account' }
  if (parts.length === 1)
    return { firstname: parts[0]!, lastname: 'Student' }
  return {
    firstname: parts[0]!,
    lastname: parts.slice(1).join(' '),
  }
}

function extractPhoneForPayWay(contact: string | null | undefined): string {
  const raw = String(contact || '').trim()
  if (!raw || raw.startsWith('@'))
    return ''
  const digits = raw.replace(/[^\d+]/g, '')
  return digits.length >= 6 ? digits.slice(0, 20) : ''
}

function monthToSerial(ym: string): number {
  const [y, m] = ym.split('-').map(Number)
  return (y || 0) * 12 + ((m || 1) - 1)
}

function isWithinPayableMonthWindow(targetMonth: string, currentMonth: string): boolean {
  const diff = monthToSerial(targetMonth) - monthToSerial(currentMonth)
  return diff >= -6 && diff <= 2
}

function convertKhrToUsdCeil(khrAmount: number, exchangeRate: number): number {
  return Math.ceil((khrAmount / exchangeRate) * 100 - 1e-9) / 100
}

function buildPayWayItems(
  classes: Array<{ subject: string, grade?: string | null, group_name?: string | null, price: number, currency?: string | null }>,
  chargedAmount: number,
  chargedCurrency: 'USD' | 'KHR',
  month: string,
  exchangeRate: number | null,
): PayWayPurchaseItem[] {
  if (classes.length === 0) {
    return [{ name: `Tuition ${month}`, quantity: 1, price: chargedAmount }]
  }

  const allMatchChargedCurrency = classes.every(cls => normalizeClassCurrency(cls.currency) === chargedCurrency)
  const rawSum = classes.reduce((sum, cls) => sum + (Number(cls.price) || 0), 0)
  // If paying full amount matching sum of same-currency class fees, list each enrolled class cleanly; otherwise list consolidated tuition line.
  if (!exchangeRate && allMatchChargedCurrency && Math.abs(rawSum - chargedAmount) <= 0.01) {
    return classes.map(cls => ({
      name: formatClassDisplayName(cls).slice(0, 80) || cls.subject,
      quantity: 1,
      price: chargedCurrency === 'KHR' ? Math.round(cls.price) : roundCurrency(cls.price),
    }))
  }

  const names = classes.map(cls => formatClassDisplayName(cls) || cls.subject).join(', ')
  return [{
    name: `Tuition (${month}) - ${names}`.slice(0, 100),
    quantity: 1,
    price: chargedCurrency === 'KHR' ? Math.round(chargedAmount) : roundCurrency(chargedAmount),
  }]
}

async function loadReceiptSafe(supabase: SupabaseClient, receiptId: string | null | undefined): Promise<ReceiptDTO | null> {
  if (!receiptId)
    return null
  try {
    return await getReceiptById(supabase, receiptId)
  }
  catch {
    return null
  }
}

export async function createStudentPayWayCheckout(
  supabase: SupabaseClient,
  cfg: AbaPayWayConfig,
  appUserId: string,
  input: CreatePayWayCheckoutInput = {},
  fetchImpl: typeof fetch = fetch,
  opts: { onSettled?: (ctx: PayWaySettlementNotification) => void } = {},
): Promise<PayWayCheckoutDTO> {
  const endpoints = resolvePayWayEndpoints(cfg.apiUrl, cfg.paywayEnv)
  const [portal, settings] = await Promise.all([
    getStudentPortalMe(supabase, appUserId, {
      paywayEnabled: true,
      paywaySandbox: endpoints.isSandbox,
    }),
    getSchoolSettings(supabase),
  ])

  const student = portal.student
  if (!student) {
    throw createError({ statusCode: 404, message: 'Student profile not found.' })
  }
  if (student.active === false) {
    throw createError({ statusCode: 403, message: 'Your student account is currently inactive. Please contact your teacher.' })
  }
  if (student.classes.length === 0) {
    throw createError({ statusCode: 400, message: 'Enroll in a class before making an online payment.' })
  }

  const targetMonth = input.month || portal.currentMonth
  if (!isWithinPayableMonthWindow(targetMonth, portal.currentMonth)) {
    throw createError({ statusCode: 400, message: 'Selected month is outside the allowed payment window.' })
  }
  const period = `${targetMonth}-01`
  const todayIso = new Date().toISOString().slice(0, 10)

  const summedClasses = sumClassesTuition(student.classes, {
    fallbackCurrency: settings.default_currency,
    exchangeRateKhr: settings.exchange_rate_khr,
  })
  let monthRemaining = 0
  let monthCurrency = summedClasses.currency || settings.default_currency || 'USD'
  let monthStatus = 'unpaid'

  if (targetMonth === portal.currentMonth && portal.currentPayment) {
    monthRemaining = portal.currentPayment.remaining
    monthCurrency = portal.currentPayment.currency || monthCurrency
    monthStatus = portal.currentPayment.status
  }
  else {
    const { data: monthPayRow, error: payLookupErr } = await supabase
      .from('payments')
      .select('id, amount, paid_amount, currency, status, due_date')
      .eq('student_id', student.id)
      .eq('period', period)
      .maybeSingle()

    if (payLookupErr) {
      throw createError({ statusCode: 500, message: payLookupErr.message })
    }

    const tuition = calculateEffectiveTuition({
      classPrice: summedClasses.total,
      customFeeOverride: student.custom_fee_override,
      discountAmount: student.discount_amount,
      isFreeTuition: student.is_free_tuition,
    })

    if (monthPayRow && !(monthPayRow.status !== 'waived' && Number(monthPayRow.amount) === 0 && Number(monthPayRow.paid_amount) === 0 && !student.is_free_tuition && tuition.netAmount > 0)) {
      const resolved = resolvePaymentState(
        Number(monthPayRow.amount) || 0,
        Number(monthPayRow.paid_amount) || 0,
        monthPayRow.status,
        monthPayRow.due_date ? { dueDate: monthPayRow.due_date, today: todayIso } : undefined,
      )
      monthRemaining = resolved.remaining
      monthCurrency = monthPayRow.currency || monthCurrency
      monthStatus = resolved.status
    }
    else {
      monthRemaining = tuition.netAmount
      monthStatus = tuition.waived ? 'waived' : 'unpaid'
    }
  }

  if (monthStatus === 'waived' || monthRemaining <= 0) {
    throw createError({ statusCode: 400, message: 'Your tuition for this month is already paid.' })
  }

  const invoiceAmount = input.amount !== undefined
    ? roundCurrency(input.amount)
    : roundCurrency(monthRemaining)

  if (!Number.isFinite(invoiceAmount) || invoiceAmount <= 0) {
    throw createError({ statusCode: 400, message: 'Payment amount must be greater than 0.' })
  }
  if (invoiceAmount > monthRemaining + 0.001) {
    throw createError({ statusCode: 400, message: 'Payment amount cannot exceed your remaining balance.' })
  }

  const normalizedInvoiceCurrency = normalizePayWayInvoiceCurrency(monthCurrency)
  if (invoiceAmount < monthRemaining - 0.001) {
    if (normalizedInvoiceCurrency === 'KHR' && invoiceAmount < 4000) {
      throw createError({ statusCode: 400, message: 'Minimum partial payment is 4,000 KHR.' })
    }
    if (normalizedInvoiceCurrency === 'USD' && invoiceAmount < 1) {
      throw createError({ statusCode: 400, message: 'Minimum partial payment is $1.00 USD.' })
    }
  }

  const exchangeRate = Number(settings.exchange_rate_khr) > 0 ? Number(settings.exchange_rate_khr) : 4100

  // Inspect existing pending transactions for this period first so already-paid QRs are settled
  // instead of issuing a second payable QR that could cause an accidental double-payment.
  const { data: pendingData, error: pendingErr } = await supabase
    .from('payway_transactions')
    .select('*')
    .eq('student_id', student.id)
    .eq('period', period)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })

  if (pendingErr) {
    if (isMissingPayWayTableError(pendingErr))
      throw createError({ statusCode: 400, message: PAYWAY_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: pendingErr.message })
  }

  const pendingRows = (pendingData ?? []) as RawPayWayTxRow[]
  const latestPending = pendingRows[0]
  if (latestPending) {
    const createdMs = new Date(latestPending.created_at).getTime()
    if (Number.isFinite(createdMs) && Date.now() - createdMs < 30 * 60 * 1000) {
      try {
        const verified = await verifyAndSettlePayWayTransaction(supabase, cfg, latestPending.tran_id, {
          appUserId,
          fetchImpl,
        })
        if (verified.dto.status === 'approved') {
          if (verified.settledNow && verified.notificationContext) {
            opts.onSettled?.(verified.notificationContext)
          }
          const verifiedInvCur = normalizePayWayInvoiceCurrency(verified.dto.invoiceCurrency)
          const verifiedChgCur = normalizePayWayInvoiceCurrency(verified.dto.chargedCurrency)
          const settledRate = verifiedChgCur !== verifiedInvCur ? exchangeRate : null
          return {
            tranId: verified.dto.tranId,
            period: latestPending.period,
            month: targetMonth,
            invoiceAmount: verified.dto.invoiceAmount,
            invoiceCurrency: verifiedInvCur,
            chargedAmount: verified.dto.chargedAmount,
            chargedCurrency: verifiedChgCur,
            exchangeRateApplied: settledRate,
            qrString: latestPending.qr_string || '',
            qrImage: latestPending.qr_image,
            abapayDeeplink: latestPending.abapay_deeplink,
            appStoreUrl: 'https://itunes.apple.com/al/app/aba-mobile-bank/id968860649?mt=8',
            playStoreUrl: 'https://play.google.com/store/apps/details?id=com.paygo24.ibank',
            expiresAt: verified.dto.expiresAt,
            status: 'approved',
            isSandbox: endpoints.isSandbox,
            items: buildPayWayItems(student.classes, verified.dto.chargedAmount, verifiedChgCur, targetMonth, settledRate),
            receiptId: verified.dto.receiptId,
            receiptNumber: verified.dto.receiptNumber,
            receipt: verified.dto.receipt,
            apv: verified.dto.apv,
          }
        }
      }
      catch {
        // Transient gateway verification failure during pre-check; continue safely
      }
    }
  }

  // Check if we already have a fresh pending QR for this exact invoice & amount
  if (!input.forceNew) {
    const minReuseTime = Date.now() + 90_000
    const reusable = pendingRows.find(row =>
      Math.abs(Number(row.invoice_amount) - invoiceAmount) <= 0.01
      && normalizePayWayInvoiceCurrency(row.invoice_currency) === normalizedInvoiceCurrency
      && Boolean(row.qr_string)
      && new Date(row.expires_at).getTime() > minReuseTime,
    )

    if (reusable) {
      const reusedRate = reusable.charged_currency !== normalizedInvoiceCurrency ? exchangeRate : null
      const reusedItems = buildPayWayItems(
        student.classes,
        Number(reusable.charged_amount),
        normalizePayWayInvoiceCurrency(reusable.charged_currency),
        targetMonth,
        reusedRate,
      )
      return {
        tranId: reusable.tran_id,
        period: reusable.period,
        month: targetMonth,
        invoiceAmount: roundCurrency(Number(reusable.invoice_amount)),
        invoiceCurrency: normalizedInvoiceCurrency,
        chargedAmount: roundCurrency(Number(reusable.charged_amount)),
        chargedCurrency: normalizePayWayInvoiceCurrency(reusable.charged_currency),
        exchangeRateApplied: reusedRate,
        qrString: reusable.qr_string || '',
        qrImage: reusable.qr_image,
        abapayDeeplink: reusable.abapay_deeplink,
        appStoreUrl: 'https://itunes.apple.com/al/app/aba-mobile-bank/id968860649?mt=8',
        playStoreUrl: 'https://play.google.com/store/apps/details?id=com.paygo24.ibank',
        expiresAt: reusable.expires_at,
        status: 'pending',
        isSandbox: endpoints.isSandbox,
        items: reusedItems,
      }
    }
  }

  const { firstname, lastname } = splitFullName(student.full_name)
  const phone = extractPhoneForPayWay(student.contact) || extractPhoneForPayWay(student.parent_phone)
  const appBase = normalizeAppUrl(cfg.appUrl)
  const returnUrl = `${appBase}/api/payments/payway/webhook`
  const returnParams = JSON.stringify({ studentId: student.id, period })

  let tranId = generatePayWayTranId()
  let chargedCurrency: 'USD' | 'KHR' = normalizedInvoiceCurrency
  let chargedAmount = invoiceAmount
  let appliedExchangeRate: number | null = null

  // ABA KHR minimum is 100 KHR; if smaller, convert immediately to USD
  if (chargedCurrency === 'KHR' && chargedAmount < 100) {
    chargedCurrency = 'USD'
    chargedAmount = convertKhrToUsdCeil(invoiceAmount, exchangeRate)
    appliedExchangeRate = exchangeRate
  }

  if (chargedCurrency === 'USD' && chargedAmount < 0.01) {
    throw createError({ statusCode: 400, message: 'Amount is below the minimum online payment ($0.01 USD).' })
  }

  let items = buildPayWayItems(student.classes, chargedAmount, chargedCurrency, targetMonth, appliedExchangeRate)
  let purchaseRes = await requestPayWayPurchase(cfg, {
    tranId,
    amount: chargedAmount,
    currency: chargedCurrency,
    items,
    firstname,
    lastname,
    phone,
    returnUrl,
    continueSuccessUrl: `${appBase}/student?tab=tuition&payway_tran=${tranId}`,
    returnParams,
    lifetimeMinutes: PAYWAY_LIFETIME_MINUTES,
    paymentOption: 'abapay_khqr_deeplink',
  }, fetchImpl)

  // Merchant accounts limited to USD (e.g. ABA Sandbox returning code 12 for KHR): auto-convert KHR -> USD cleanly
  if (!purchaseRes.ok && String(purchaseRes.code) === '12' && normalizedInvoiceCurrency === 'KHR') {
    const convertedUsd = convertKhrToUsdCeil(invoiceAmount, exchangeRate)
    if (convertedUsd < 0.01) {
      throw createError({ statusCode: 400, message: 'Amount is below the minimum online payment ($0.01 USD).' })
    }
    tranId = generatePayWayTranId()
    chargedCurrency = 'USD'
    chargedAmount = convertedUsd
    appliedExchangeRate = exchangeRate
    items = buildPayWayItems(student.classes, chargedAmount, chargedCurrency, targetMonth, appliedExchangeRate)
    purchaseRes = await requestPayWayPurchase(cfg, {
      tranId,
      amount: chargedAmount,
      currency: chargedCurrency,
      items,
      firstname,
      lastname,
      phone,
      returnUrl,
      continueSuccessUrl: `${appBase}/student?tab=tuition&payway_tran=${tranId}`,
      returnParams,
      lifetimeMinutes: PAYWAY_LIFETIME_MINUTES,
      paymentOption: 'abapay_khqr_deeplink',
    }, fetchImpl)
  }

  if (!purchaseRes.ok) {
    throw createError({
      statusCode: 502,
      message: purchaseRes.message || 'Unable to connect to ABA PayWay right now.',
    })
  }

  const stalePendingIds = pendingRows.map(r => r.id).filter(Boolean)
  if (stalePendingIds.length > 0) {
    await supabase
      .from('payway_transactions')
      .update({
        status: 'cancelled',
        updated_at: new Date().toISOString(),
      })
      .in('id', stalePendingIds)
      .is('settled_at', null)
  }

  const studentTeacherId = (student as unknown as { teacher_id?: string | null }).teacher_id ?? null
  const primaryClassId = student.class_id ?? student.classIds[0] ?? null

  const expiresAt = new Date(Date.now() + PAYWAY_LIFETIME_MINUTES * 60 * 1000).toISOString()
  const baseKhqrRow = {
    tran_id: tranId,
    student_id: student.id,
    app_user_id: appUserId,
    period,
    invoice_amount: invoiceAmount,
    invoice_currency: normalizedInvoiceCurrency,
    charged_amount: chargedAmount,
    charged_currency: chargedCurrency,
    payment_option: 'abapay_khqr_deeplink',
    status: 'pending',
    qr_string: purchaseRes.qrString,
    qr_image: purchaseRes.qrImage,
    abapay_deeplink: purchaseRes.abapayDeeplink,
    provider_status: purchaseRes.raw,
    expires_at: expiresAt,
  }

  let { error: insertErr } = await supabase
    .from('payway_transactions')
    .insert({
      ...baseKhqrRow,
      teacher_id: studentTeacherId,
      class_id: primaryClassId,
      billing_month: targetMonth,
      expected_amount: invoiceAmount,
      method: 'khqr',
      provider: 'payway',
      created_by: appUserId,
    })

  if (insertErr && isMissingPayWayColumnError(insertErr)) {
    const legacyInsert = await supabase
      .from('payway_transactions')
      .insert(baseKhqrRow)
    insertErr = legacyInsert.error
  }

  if (insertErr) {
    if (isMissingPayWayTableError(insertErr))
      throw createError({ statusCode: 400, message: PAYWAY_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: insertErr.message })
  }

  return {
    tranId,
    period,
    month: targetMonth,
    invoiceAmount,
    invoiceCurrency: normalizedInvoiceCurrency,
    chargedAmount,
    chargedCurrency,
    exchangeRateApplied: appliedExchangeRate,
    qrString: purchaseRes.qrString,
    qrImage: purchaseRes.qrImage,
    abapayDeeplink: purchaseRes.abapayDeeplink,
    appStoreUrl: purchaseRes.appStoreUrl,
    playStoreUrl: purchaseRes.playStoreUrl,
    expiresAt,
    status: 'pending',
    isSandbox: endpoints.isSandbox,
    items,
  }
}

export async function createCardPaymentCheckout(
  supabase: SupabaseClient,
  cfg: AbaPayWayConfig,
  params: {
    callerUserId: string
    callerRole: 'admin' | 'student'
    studentId?: string
    classId?: string | null
    billingMonth?: string
    amount?: number
  },
): Promise<PayWayCardCheckoutDTO> {
  const endpoints = resolvePayWayEndpoints(cfg.apiUrl, cfg.paywayEnv)
  const [settings, currentMonth] = await Promise.all([
    getSchoolSettings(supabase),
    Promise.resolve(resolvePhnomPenhCurrentMonth()),
  ])

  let targetStudentId = params.studentId
  if (params.callerRole === 'student') {
    const { data: ownStu, error: ownErr } = await supabase
      .from('students')
      .select('id, teacher_id, active')
      .eq('app_user_id', params.callerUserId)
      .maybeSingle()

    if (ownErr)
      throw createError({ statusCode: 500, message: ownErr.message })
    if (!ownStu)
      throw createError({ statusCode: 404, message: 'Student profile not found.' })
    if (targetStudentId && targetStudentId !== ownStu.id)
      throw createError({ statusCode: 403, message: 'Students can only pay for their own tuition.' })
    targetStudentId = String(ownStu.id)
  }

  if (!targetStudentId) {
    throw createError({ statusCode: 400, message: 'studentId is required.' })
  }

  const detail = await getStudentDetail(supabase, targetStudentId)
  const student = detail.student
  if (student.active === false) {
    throw createError({ statusCode: 403, message: 'Student account is currently inactive.' })
  }

  // Enforce multi-teacher isolation when caller is a teacher/admin and student belongs to another teacher
  const studentTeacherId = (student as unknown as { teacher_id?: string | null }).teacher_id ?? null
  if (params.callerRole === 'admin' && studentTeacherId && studentTeacherId !== params.callerUserId) {
    throw createError({ statusCode: 403, message: 'You can only manage payments for your own students.' })
  }

  if (student.classes.length === 0 && student.custom_fee_override === null) {
    throw createError({ statusCode: 400, message: 'Student must be enrolled in a class before paying tuition.' })
  }

  const selectedClass = params.classId
    ? student.classes.find(c => c.id === params.classId)
    : (student.classes[0] ?? null)
  if (params.classId && !selectedClass) {
    throw createError({ statusCode: 400, message: 'Student is not enrolled in the specified class.' })
  }

  const billingMonth = params.billingMonth || currentMonth
  if (!isWithinPayableMonthWindow(billingMonth, currentMonth)) {
    throw createError({ statusCode: 400, message: 'Selected billing month is outside the allowed payment window.' })
  }
  const period = `${billingMonth}-01`
  const todayIso = new Date().toISOString().slice(0, 10)
  const exchangeRate = Number(settings.exchange_rate_khr) > 0 ? Number(settings.exchange_rate_khr) : 4100

  // Authoritative remaining balance from DB (never trust browser amounts)
  const summedClasses = sumClassesTuition(student.classes, {
    fallbackCurrency: settings.default_currency,
    exchangeRateKhr: settings.exchange_rate_khr,
  })
  const tuition = calculateEffectiveTuition({
    classPrice: summedClasses.total,
    customFeeOverride: student.custom_fee_override,
    discountAmount: student.discount_amount,
    isFreeTuition: student.is_free_tuition,
  })

  const { data: monthPayRow, error: payLookupErr } = await supabase
    .from('payments')
    .select('id, amount, paid_amount, currency, status, due_date')
    .eq('student_id', student.id)
    .eq('period', period)
    .maybeSingle()

  if (payLookupErr) {
    throw createError({ statusCode: 500, message: payLookupErr.message })
  }

  let invoiceRemaining = tuition.netAmount
  let invoiceCurrency = summedClasses.currency || settings.default_currency || 'USD'
  let monthStatus: PaymentStatus = tuition.waived ? 'waived' : 'unpaid'

  if (monthPayRow && !(monthPayRow.status !== 'waived' && Number(monthPayRow.amount) === 0 && Number(monthPayRow.paid_amount) === 0 && !student.is_free_tuition && tuition.netAmount > 0)) {
    const resolved = resolvePaymentState(
      Number(monthPayRow.amount) || 0,
      Number(monthPayRow.paid_amount) || 0,
      monthPayRow.status,
      monthPayRow.due_date ? { dueDate: monthPayRow.due_date, today: todayIso } : undefined,
    )
    invoiceRemaining = resolved.remaining
    invoiceCurrency = monthPayRow.currency || invoiceCurrency
    monthStatus = resolved.status
  }

  if (monthStatus === 'waived' || invoiceRemaining <= 0) {
    throw createError({ statusCode: 400, message: 'Tuition for this billing month is already paid.' })
  }

  const normalizedInvoiceCurrency = normalizePayWayInvoiceCurrency(invoiceCurrency)
  const remainingUsd = normalizedInvoiceCurrency === 'KHR'
    ? convertKhrToUsdCeil(invoiceRemaining, exchangeRate)
    : roundCurrency(invoiceRemaining)

  const chargeUsd = params.amount !== undefined
    ? roundCurrency(params.amount)
    : remainingUsd

  if (!Number.isFinite(chargeUsd) || chargeUsd <= 0) {
    throw createError({ statusCode: 400, message: 'Payment amount must be greater than 0.' })
  }
  if (chargeUsd > remainingUsd + 0.001) {
    throw createError({ statusCode: 400, message: 'Payment amount cannot exceed remaining balance.' })
  }
  if (chargeUsd < 0.01) {
    throw createError({ statusCode: 400, message: 'Minimum card payment is $0.01 USD.' })
  }

  // Invoice amount stored in invoice currency so partial KHR-backed balances stay proportional, or 1:1 USD
  const invoiceAmountCredit = normalizedInvoiceCurrency === 'USD'
    ? chargeUsd
    : Math.min(invoiceRemaining, Math.round(chargeUsd * exchangeRate))

  const { firstname, lastname } = splitFullName(student.full_name)
  const phone = extractPhoneForPayWay(student.contact) || extractPhoneForPayWay(student.parent_phone)
  const appBase = normalizeAppUrl(cfg.appUrl)
  const tranId = generatePayWayTranId()
  const resolvedTeacherId = studentTeacherId ?? ((selectedClass as unknown as { teacher_id?: string | null } | null)?.teacher_id ?? null)
  const resolvedClassId = selectedClass?.id ?? student.class_id ?? null

  const items = buildPayWayItems(
    student.classes,
    chargeUsd,
    'USD',
    billingMonth,
    normalizedInvoiceCurrency === 'KHR' ? exchangeRate : null,
  )

  const popup = await buildPayWayCardPopupFields(cfg, {
    tranId,
    amount: chargeUsd,
    currency: 'USD',
    items,
    firstname,
    lastname,
    phone,
    returnUrl: `${appBase}/api/payments/payway-return`,
    cancelUrl: `${appBase}/student?tab=tuition&payway_tran=${tranId}&payway_cancelled=1`,
    continueSuccessUrl: `${appBase}/student?tab=tuition&payway_tran=${tranId}`,
    returnParams: JSON.stringify({
      studentId: student.id,
      teacherId: resolvedTeacherId,
      classId: resolvedClassId,
      billingMonth,
    }),
    lifetimeMinutes: PAYWAY_LIFETIME_MINUTES,
  })

  const expiresAt = new Date(Date.now() + PAYWAY_LIFETIME_MINUTES * 60 * 1000).toISOString()
  const baseCardRow = {
    tran_id: tranId,
    student_id: student.id,
    app_user_id: student.app_user_id || params.callerUserId,
    period,
    invoice_amount: invoiceAmountCredit,
    invoice_currency: normalizedInvoiceCurrency,
    charged_amount: chargeUsd,
    charged_currency: 'USD',
    payment_option: 'cards',
    status: 'pending',
    expires_at: expiresAt,
  }

  let { data: insertedRow, error: insertErr } = await supabase
    .from('payway_transactions')
    .insert({
      ...baseCardRow,
      teacher_id: resolvedTeacherId,
      class_id: resolvedClassId,
      billing_month: billingMonth,
      expected_amount: remainingUsd,
      method: 'card',
      provider: 'payway',
      created_by: params.callerUserId,
    })
    .select('id')
    .single()

  if (insertErr && isMissingPayWayColumnError(insertErr)) {
    const legacyCardInsert = await supabase
      .from('payway_transactions')
      .insert(baseCardRow)
      .select('id')
      .single()
    insertedRow = legacyCardInsert.data
    insertErr = legacyCardInsert.error
  }

  if (insertErr || !insertedRow) {
    if (isMissingPayWayTableError(insertErr))
      throw createError({ statusCode: 400, message: PAYWAY_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: insertErr?.message || 'Failed to create card payment session' })
  }

  const paymentRowId = String(insertedRow.id)
  await logPaymentEvent(supabase, {
    paymentId: paymentRowId,
    teacherId: resolvedTeacherId,
    studentId: student.id,
    event: 'created',
    detail: {
      tran_id: tranId,
      method: 'card',
      billing_month: billingMonth,
      class_id: resolvedClassId,
      expected_amount: remainingUsd,
      amount: chargeUsd,
      currency: 'USD',
      is_sandbox: endpoints.isSandbox,
    },
  })

  return {
    paymentId: paymentRowId,
    tranId,
    studentId: student.id,
    teacherId: resolvedTeacherId,
    classId: resolvedClassId,
    billingMonth,
    expectedAmount: remainingUsd,
    amount: chargeUsd,
    currency: 'USD',
    method: 'card',
    status: 'pending',
    isSandbox: endpoints.isSandbox,
    purchaseUrl: popup.purchaseUrl,
    fields: popup.fields,
    expiresAt,
  }
}

export async function verifyAndSettlePayWayTransaction(
  supabase: SupabaseClient,
  cfg: AbaPayWayConfig,
  identifier: string,
  opts: {
    appUserId?: string
    teacherId?: string
    by?: 'tran_id' | 'id'
    source?: 'verify' | 'callback' | 'poll'
    fetchImpl?: typeof fetch
  } = {},
): Promise<{
  settledNow: boolean
  dto: PayWayStatusDTO
  txMeta?: {
    paymentId: string
    paymentStatus: PaymentStatus | null
    payerMasked: string | null
    method: 'card' | 'khqr'
  }
  notificationContext?: PayWaySettlementNotification
}> {
  const lookupColumn = opts.by === 'id' ? 'id' : 'tran_id'
  const { data: txRaw, error: lookupErr } = await supabase
    .from('payway_transactions')
    .select('*')
    .eq(lookupColumn, identifier)
    .maybeSingle()

  if (lookupErr) {
    if (isMissingPayWayTableError(lookupErr))
      throw createError({ statusCode: 400, message: PAYWAY_MIGRATION_HINT })
    throw createError({ statusCode: 500, message: lookupErr.message })
  }

  const tx = txRaw as RawPayWayTxRow | null
  if (!tx) {
    throw createError({ statusCode: 404, message: 'PayWay transaction not found' })
  }

  if (opts.appUserId && tx.app_user_id !== opts.appUserId) {
    throw createError({ statusCode: 403, message: 'You can only check your own payments.' })
  }
  if (opts.teacherId && tx.teacher_id && tx.teacher_id !== opts.teacherId) {
    throw createError({ statusCode: 403, message: 'You can only verify payments belonging to your students.' })
  }

  if (opts.source === 'callback') {
    await logPaymentEvent(supabase, {
      paymentId: tx.id,
      teacherId: tx.teacher_id ?? null,
      studentId: tx.student_id,
      event: 'callback_received',
      detail: { tran_id: tx.tran_id },
    })
  }

  const resolvedMethod: 'card' | 'khqr' = (tx.method === 'card' || tx.payment_option === 'cards') ? 'card' : 'khqr'

  if (tx.status === 'approved' && tx.settled_at) {
    const existingReceipt = await loadReceiptSafe(supabase, tx.receipt_id)
    const payStatusRow = tx.payment_id
      ? await supabase.from('payments').select('status').eq('id', tx.payment_id).maybeSingle()
      : null
    const currentPayStatus = (payStatusRow?.data?.status as PaymentStatus | undefined) ?? 'paid'

    return {
      settledNow: false,
      txMeta: {
        paymentId: tx.id,
        paymentStatus: currentPayStatus,
        payerMasked: tx.payer_masked ?? extractMaskedPayerLast4(tx.payer_account) ?? null,
        method: resolvedMethod,
      },
      dto: {
        tranId: tx.tran_id,
        status: 'approved',
        apv: tx.apv,
        bankRef: tx.bank_ref,
        paidAt: tx.paid_at,
        expiresAt: tx.expires_at,
        invoiceAmount: roundCurrency(Number(tx.invoice_amount)),
        invoiceCurrency: tx.invoice_currency,
        chargedAmount: roundCurrency(Number(tx.charged_amount)),
        chargedCurrency: tx.charged_currency,
        payerMasked: tx.payer_masked ?? extractMaskedPayerLast4(tx.payer_account) ?? null,
        method: resolvedMethod,
        receiptId: tx.receipt_id,
        receiptNumber: existingReceipt?.receipt_number ?? null,
        receipt: existingReceipt,
        alreadySettled: true,
      },
    }
  }

  if (tx.status === 'declined' || tx.status === 'cancelled') {
    return {
      settledNow: false,
      txMeta: {
        paymentId: tx.id,
        paymentStatus: null,
        payerMasked: tx.payer_masked ?? null,
        method: resolvedMethod,
      },
      dto: {
        tranId: tx.tran_id,
        status: tx.status,
        apv: tx.apv,
        bankRef: tx.bank_ref,
        paidAt: tx.paid_at,
        expiresAt: tx.expires_at,
        invoiceAmount: roundCurrency(Number(tx.invoice_amount)),
        invoiceCurrency: tx.invoice_currency,
        chargedAmount: roundCurrency(Number(tx.charged_amount)),
        chargedCurrency: tx.charged_currency,
        payerMasked: tx.payer_masked ?? null,
        method: resolvedMethod,
        receiptId: tx.receipt_id,
        receiptNumber: null,
        receipt: null,
      },
    }
  }

  let check: Awaited<ReturnType<typeof checkPayWayTransaction>>
  try {
    check = await checkPayWayTransaction(cfg, tx.tran_id, opts.fetchImpl)
  }
  catch (err: any) {
    throw createError({
      statusCode: 502,
      message: err?.message || 'Unable to verify payment status with ABA PayWay.',
    })
  }

  if (check.state === 'approved') {
    const chargedExpected = Number(tx.charged_amount) || 0
    const tolerance = tx.charged_currency === 'KHR' ? 1 : 0.01
    if (!Number.isFinite(check.totalAmount) || check.totalAmount <= 0 || Math.abs(check.totalAmount - chargedExpected) > tolerance) {
      await logPaymentEvent(supabase, {
        paymentId: tx.id,
        teacherId: tx.teacher_id ?? null,
        studentId: tx.student_id,
        event: 'rejected_mismatch',
        detail: {
          tran_id: tx.tran_id,
          expected_amount: chargedExpected,
          expected_currency: tx.charged_currency,
          received_amount: check.totalAmount,
          received_currency: check.currency,
        },
      })
      throw createError({ statusCode: 400, message: 'Verified payment amount does not match transaction.' })
    }
    if (check.currency && check.currency !== String(tx.charged_currency || '').toUpperCase()) {
      await logPaymentEvent(supabase, {
        paymentId: tx.id,
        teacherId: tx.teacher_id ?? null,
        studentId: tx.student_id,
        event: 'rejected_mismatch',
        detail: {
          tran_id: tx.tran_id,
          expected_currency: tx.charged_currency,
          received_currency: check.currency,
        },
      })
      throw createError({ statusCode: 400, message: 'Verified payment currency does not match transaction.' })
    }

    const nowIso = new Date().toISOString()
    const paidAtIso = check.transactionDate && !Number.isNaN(new Date(check.transactionDate).getTime())
      ? new Date(check.transactionDate).toISOString()
      : nowIso
    const payerMasked = extractMaskedPayerLast4(check.payerAccount, check.raw?.data)

    const baseClaimPayload = {
      status: 'approved',
      apv: check.apv,
      bank_ref: check.bankRef,
      payer_account: payerMasked ?? check.payerAccount,
      payment_type: check.paymentType,
      paid_at: paidAtIso,
      settled_at: nowIso,
      provider_status: check.raw,
      updated_at: nowIso,
    }

    // Atomic settlement lock: only one concurrent caller (webhook or polling) wins settled_at IS NULL
    let { data: claimedRaw, error: claimErr } = await supabase
      .from('payway_transactions')
      .update({
        ...baseClaimPayload,
        payer_masked: payerMasked,
      })
      .eq('tran_id', tx.tran_id)
      .is('settled_at', null)
      .select('*')
      .maybeSingle()

    if (claimErr && isMissingPayWayColumnError(claimErr)) {
      const legacyClaim = await supabase
        .from('payway_transactions')
        .update(baseClaimPayload)
        .eq('tran_id', tx.tran_id)
        .is('settled_at', null)
        .select('*')
        .maybeSingle()
      claimedRaw = legacyClaim.data
      claimErr = legacyClaim.error
    }

    if (claimErr) {
      throw createError({ statusCode: 500, message: claimErr.message })
    }

    const claimed = claimedRaw as RawPayWayTxRow | null
    if (!claimed) {
      const { data: latestRaw } = await supabase
        .from('payway_transactions')
        .select('*')
        .eq('tran_id', tx.tran_id)
        .maybeSingle()
      const latest = (latestRaw as RawPayWayTxRow | null) ?? tx
      const existingReceipt = await loadReceiptSafe(supabase, latest.receipt_id)
      return {
        settledNow: false,
        txMeta: {
          paymentId: latest.id,
          paymentStatus: 'paid',
          payerMasked: latest.payer_masked ?? payerMasked ?? null,
          method: resolvedMethod,
        },
        dto: {
          tranId: latest.tran_id,
          status: 'approved',
          apv: latest.apv,
          bankRef: latest.bank_ref,
          paidAt: latest.paid_at,
          expiresAt: latest.expires_at,
          invoiceAmount: roundCurrency(Number(latest.invoice_amount)),
          invoiceCurrency: latest.invoice_currency,
          chargedAmount: roundCurrency(Number(latest.charged_amount)),
          chargedCurrency: latest.charged_currency,
          payerMasked: latest.payer_masked ?? payerMasked ?? null,
          method: resolvedMethod,
          receiptId: latest.receipt_id,
          receiptNumber: existingReceipt?.receipt_number ?? null,
          receipt: existingReceipt,
          alreadySettled: true,
        },
      }
    }

    let savedPayment: Awaited<ReturnType<typeof upsertPayment>>
    let existingPayId: string | null = null
    try {
      const [detail, settings, existingPayRes] = await Promise.all([
        getStudentDetail(supabase, claimed.student_id),
        getSchoolSettings(supabase),
        supabase
          .from('payments')
          .select('id, amount, paid_amount, status')
          .eq('student_id', claimed.student_id)
          .eq('period', claimed.period)
          .maybeSingle(),
      ])

      const stu = detail.student
      const stuTeacherId = (stu as unknown as { teacher_id?: string | null }).teacher_id ?? null
      const totalClassPrice = sumClassesTuition(stu.classes, {
        fallbackCurrency: settings.default_currency,
        exchangeRateKhr: settings.exchange_rate_khr,
      }).total
      const tuition = calculateEffectiveTuition({
        classPrice: totalClassPrice,
        customFeeOverride: stu.custom_fee_override,
        discountAmount: stu.discount_amount,
        isFreeTuition: stu.is_free_tuition,
      })

      const existingPay = existingPayRes.error ? null : existingPayRes.data
      existingPayId = existingPay?.id ?? null
      const prevPaid = existingPay
        ? Number(existingPay.paid_amount ?? (existingPay.status === 'paid' ? existingPay.amount : 0)) || 0
        : 0
      const isStaleZero = Boolean(existingPay && existingPay.status !== 'waived' && Number(existingPay.amount) === 0 && prevPaid === 0 && !stu.is_free_tuition && tuition.netAmount > 0)
      const expectedTotal = existingPay && !isStaleZero
        ? (Number(existingPay.amount) || tuition.netAmount)
        : tuition.netAmount

      const newPaidAmount = roundCurrency(prevPaid + Number(claimed.invoice_amount))
      const finalTotal = roundCurrency(expectedTotal > 0 ? expectedTotal : newPaidAmount)
      const month = claimed.period.slice(0, 7)

      savedPayment = await upsertPayment(
        supabase,
        {
          studentId: claimed.student_id,
          month,
          amount: finalTotal,
          paidAmount: newPaidAmount,
          ...(existingPay && !isStaleZero
            ? {}
            : {
                baseAmount: tuition.baseAmount,
                discountAmount: tuition.discountAmount,
              }),
          currency: normalizePayWayInvoiceCurrency(claimed.invoice_currency),
          paymentMethod: resolvedMethod,
          referenceNo: check.bankRef || check.apv || claimed.tran_id,
          paymentDate: paidAtIso,
          note: check.apv
            ? `ABA PayWay ${resolvedMethod === 'card' ? 'Card' : 'KHQR'} (APV ${check.apv})`
            : `ABA PayWay ${resolvedMethod === 'card' ? 'Card' : 'KHQR'} (${claimed.tran_id})`,
        },
        {
          issuedByName: 'ABA PayWay',
          teacherId: claimed.teacher_id ?? stuTeacherId,
          classId: claimed.class_id ?? stu.class_id ?? null,
          payerMasked,
        },
      )

      const receipt: ReceiptDTO | null = savedPayment.receipt ?? null
      const receiptId = receipt?.id ?? null
      const rawSavedId = (savedPayment as Record<string, any>).id ?? existingPayId
      const paymentId = rawSavedId ? String(rawSavedId) : null
      const savedStatus = ((savedPayment as Record<string, any>).status as PaymentStatus | undefined) ?? null

      await supabase
        .from('payway_transactions')
        .update({
          payment_id: paymentId,
          receipt_id: receiptId,
          updated_at: new Date().toISOString(),
        })
        .eq('tran_id', claimed.tran_id)

      await logPaymentEvent(supabase, {
        paymentId: claimed.id,
        teacherId: claimed.teacher_id ?? stuTeacherId,
        studentId: claimed.student_id,
        event: 'marked_paid',
        detail: {
          tran_id: claimed.tran_id,
          method: resolvedMethod,
          amount: roundCurrency(Number(claimed.charged_amount)),
          currency: claimed.charged_currency,
          payer_masked: payerMasked,
          apv: check.apv,
          payment_status: savedStatus,
          receipt_number: receipt?.receipt_number ?? null,
        },
      })

      return {
        settledNow: true,
        txMeta: {
          paymentId: claimed.id,
          paymentStatus: savedStatus,
          payerMasked,
          method: resolvedMethod,
        },
        dto: {
          tranId: claimed.tran_id,
          status: 'approved',
          apv: claimed.apv,
          bankRef: claimed.bank_ref,
          paidAt: claimed.paid_at,
          expiresAt: claimed.expires_at,
          invoiceAmount: roundCurrency(Number(claimed.invoice_amount)),
          invoiceCurrency: claimed.invoice_currency,
          chargedAmount: roundCurrency(Number(claimed.charged_amount)),
          chargedCurrency: claimed.charged_currency,
          payerMasked,
          method: resolvedMethod,
          receiptId,
          receiptNumber: receipt?.receipt_number ?? null,
          receipt,
        },
        notificationContext: {
          appUserId: claimed.app_user_id,
          studentName: stu.full_name,
          month,
          invoiceAmount: roundCurrency(Number(claimed.invoice_amount)),
          invoiceCurrency: normalizePayWayInvoiceCurrency(claimed.invoice_currency),
          apv: claimed.apv,
          receiptNumber: receipt?.receipt_number ?? null,
        },
      }
    }
    catch (err) {
      await supabase
        .from('payway_transactions')
        .update({
          status: 'pending',
          settled_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('tran_id', claimed.tran_id)
        .is('payment_id', null)
      throw err
    }
  }

  let nextStatus: PayWayTransactionStatus = tx.status
  if (check.state === 'declined' || check.state === 'cancelled') {
    nextStatus = check.state
    await supabase
      .from('payway_transactions')
      .update({
        status: nextStatus,
        provider_status: check.raw,
        updated_at: new Date().toISOString(),
      })
      .eq('tran_id', tx.tran_id)

    await logPaymentEvent(supabase, {
      paymentId: tx.id,
      teacherId: tx.teacher_id ?? null,
      studentId: tx.student_id,
      event: check.state === 'declined' ? 'failed' : 'cancelled',
      detail: { tran_id: tx.tran_id, provider_status: check.raw },
    })
  }
  else if (new Date(tx.expires_at).getTime() <= Date.now()) {
    nextStatus = 'expired'
    if (tx.status !== 'expired') {
      await supabase
        .from('payway_transactions')
        .update({
          status: 'expired',
          updated_at: new Date().toISOString(),
        })
        .eq('tran_id', tx.tran_id)

      await logPaymentEvent(supabase, {
        paymentId: tx.id,
        teacherId: tx.teacher_id ?? null,
        studentId: tx.student_id,
        event: 'expired',
        detail: { tran_id: tx.tran_id },
      })
    }
  }
  else {
    nextStatus = 'pending'
  }

  return {
    settledNow: false,
    txMeta: {
      paymentId: tx.id,
      paymentStatus: null,
      payerMasked: tx.payer_masked ?? null,
      method: resolvedMethod,
    },
    dto: {
      tranId: tx.tran_id,
      status: nextStatus,
      apv: tx.apv,
      bankRef: tx.bank_ref,
      paidAt: tx.paid_at,
      expiresAt: tx.expires_at,
      invoiceAmount: roundCurrency(Number(tx.invoice_amount)),
      invoiceCurrency: tx.invoice_currency,
      chargedAmount: roundCurrency(Number(tx.charged_amount)),
      chargedCurrency: tx.charged_currency,
      payerMasked: tx.payer_masked ?? null,
      method: resolvedMethod,
      receiptId: tx.receipt_id,
      receiptNumber: null,
      receipt: null,
    },
  }
}

export async function verifyPaymentForCaller(
  supabase: SupabaseClient,
  cfg: AbaPayWayConfig,
  params: {
    paymentId?: string
    tranId?: string
    callerUserId?: string
    callerRole?: 'admin' | 'student'
    source?: 'verify' | 'callback' | 'poll'
    fetchImpl?: typeof fetch
  },
): Promise<{
  settledNow: boolean
  dto: PayWayVerifyResultDTO
  notificationContext?: PayWaySettlementNotification
}> {
  const by = params.paymentId ? 'id' : 'tran_id'
  const identifier = params.paymentId || params.tranId
  if (!identifier) {
    throw createError({ statusCode: 400, message: 'Either paymentId or tranId is required.' })
  }

  const res = await verifyAndSettlePayWayTransaction(supabase, cfg, identifier, {
    by,
    appUserId: params.callerRole === 'student' ? params.callerUserId : undefined,
    teacherId: params.callerRole === 'admin' ? params.callerUserId : undefined,
    source: params.source ?? 'verify',
    fetchImpl: params.fetchImpl,
  })

  return {
    settledNow: res.settledNow,
    notificationContext: res.notificationContext,
    dto: {
      paymentId: res.txMeta?.paymentId || params.paymentId || '',
      tranId: res.dto.tranId,
      status: res.dto.status,
      paymentStatus: res.txMeta?.paymentStatus ?? null,
      amount: res.dto.chargedAmount,
      currency: res.dto.chargedCurrency,
      payerMasked: res.txMeta?.payerMasked ?? res.dto.payerMasked ?? null,
      apv: res.dto.apv,
      bankRef: res.dto.bankRef,
      paidAt: res.dto.paidAt,
      alreadySettled: Boolean(res.dto.alreadySettled),
      receiptId: res.dto.receiptId,
      receiptNumber: res.dto.receiptNumber,
      receipt: res.dto.receipt,
    },
  }
}
