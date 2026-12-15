import { constantTimeEqual } from './telegramBot'

export const DEFAULT_PAYWAY_PURCHASE_URL = 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase'

export interface AbaPayWayConfig {
  merchantId: string
  apiKey: string
  apiUrl?: string
  appUrl?: string
}

export interface PayWayPurchaseItem {
  name: string
  quantity: number
  price: number
}

export interface PayWayPurchaseHashFields {
  req_time: string
  merchant_id: string
  tran_id: string
  amount: string
  items?: string
  shipping?: string
  firstname?: string
  lastname?: string
  email?: string
  phone?: string
  type?: string
  payment_option?: string
  return_url?: string
  cancel_url?: string
  continue_success_url?: string
  return_deeplink?: string
  currency?: string
  custom_fields?: string
  return_params?: string
  payout?: string
  lifetime?: string
}

export interface PayWayPurchaseSuccess {
  ok: true
  qrString: string
  qrImage: string | null
  abapayDeeplink: string | null
  appStoreUrl: string | null
  playStoreUrl: string | null
  raw: Record<string, any>
}

export interface PayWayPurchaseFailure {
  ok: false
  code: string
  message: string
  httpStatus: number
  raw: Record<string, any> | null
}

export type PayWayPurchaseResult = PayWayPurchaseSuccess | PayWayPurchaseFailure

export interface PayWayCheckResult {
  state: 'pending' | 'approved' | 'declined' | 'cancelled'
  transactionId: string | null
  totalAmount: number
  currency: string
  apv: string | null
  bankRef: string | null
  payerAccount: string | null
  paymentType: string | null
  transactionDate: string | null
  raw: Record<string, any>
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export function utf8ToBase64(input: string): string {
  return bytesToBase64(new TextEncoder().encode(input))
}

export async function hmacSha512Base64(apiKey: string, data: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(apiKey),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data))
  return bytesToBase64(new Uint8Array(signature))
}

export function formatPayWayReqTime(date = new Date()): string {
  return date.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)
}

export function generatePayWayTranId(): string {
  const alphabet = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  const random = new Uint8Array(8)
  crypto.getRandomValues(random)
  const ts = Date.now().toString(36).toUpperCase().slice(-8)
  let suffix = ''
  for (const byte of random) {
    suffix += alphabet[byte % alphabet.length]
  }
  return `PW${ts}${suffix}`.slice(0, 20)
}

export function resolvePayWayEndpoints(apiUrl?: string): {
  purchaseUrl: string
  checkTransactionUrl: string
  isSandbox: boolean
} {
  const cleaned = String(apiUrl || '').trim().replace(/\/+$/, '')
  const purchaseUrl = cleaned || DEFAULT_PAYWAY_PURCHASE_URL
  const checkTransactionUrl = /\/payments\/purchase$/i.test(purchaseUrl)
    ? purchaseUrl.replace(/\/payments\/purchase$/i, '/payments/check-transaction-2')
    : `${purchaseUrl}/api/payment-gateway/v1/payments/check-transaction-2`

  return {
    purchaseUrl,
    checkTransactionUrl,
    isSandbox: purchaseUrl.toLowerCase().includes('sandbox'),
  }
}

export function normalizePayWayInvoiceCurrency(raw: string | null | undefined): 'USD' | 'KHR' {
  const upper = String(raw || '').trim().toUpperCase()
  if (upper === 'KHR' || upper === 'RIEL' || upper === 'REIL')
    return 'KHR'
  return 'USD'
}

export function formatPayWayAmount(amount: number, currency: 'USD' | 'KHR'): string {
  if (currency === 'KHR')
    return String(Math.round(amount))
  return amount.toFixed(2)
}

export function buildPayWayPurchaseHashInput(fields: PayWayPurchaseHashFields): string {
  return (
    (fields.req_time || '')
    + (fields.merchant_id || '')
    + (fields.tran_id || '')
    + (fields.amount || '')
    + (fields.items || '')
    + (fields.shipping || '')
    + (fields.firstname || '')
    + (fields.lastname || '')
    + (fields.email || '')
    + (fields.phone || '')
    + (fields.type || '')
    + (fields.payment_option || '')
    + (fields.return_url || '')
    + (fields.cancel_url || '')
    + (fields.continue_success_url || '')
    + (fields.return_deeplink || '')
    + (fields.currency || '')
    + (fields.custom_fields || '')
    + (fields.return_params || '')
    + (fields.payout || '')
    + (fields.lifetime || '')
  )
}

export function buildPayWayCheckHashInput(reqTime: string, merchantId: string, tranId: string): string {
  return `${reqTime}${merchantId}${tranId}`
}

export async function verifyPayWayWebhookSignature(
  rawBody: string,
  headerSignature: string | undefined | null,
  apiKey: string,
): Promise<boolean> {
  const provided = String(headerSignature || '').trim()
  if (!provided || !apiKey)
    return false
  const expected = await hmacSha512Base64(apiKey, rawBody)
  return constantTimeEqual(expected, provided)
}

export async function requestPayWayPurchase(
  cfg: AbaPayWayConfig,
  params: {
    tranId: string
    amount: number
    currency: 'USD' | 'KHR'
    items: PayWayPurchaseItem[]
    firstname: string
    lastname: string
    phone?: string | null
    returnUrl: string
    continueSuccessUrl: string
    returnParams?: string
    lifetimeMinutes?: number
    paymentOption?: string
  },
  fetchImpl: typeof fetch = fetch,
): Promise<PayWayPurchaseResult> {
  const { purchaseUrl } = resolvePayWayEndpoints(cfg.apiUrl)
  const reqTime = formatPayWayReqTime()
  const amountStr = formatPayWayAmount(params.amount, params.currency)
  const encodedItems = utf8ToBase64(JSON.stringify(params.items))
  const encodedReturnUrl = utf8ToBase64(params.returnUrl)
  const lifetime = String(Math.min(43200, Math.max(3, Math.round(params.lifetimeMinutes ?? 15))))
  const paymentOption = params.paymentOption ?? 'abapay_khqr_deeplink'
  const cleanPhone = String(params.phone || '').trim().slice(0, 30)
  const firstname = params.firstname.trim().slice(0, 60) || 'Student'
  const lastname = params.lastname.trim().slice(0, 60) || 'Account'
  const returnParams = String(params.returnParams || '').slice(0, 200)

  const hashFields: PayWayPurchaseHashFields = {
    req_time: reqTime,
    merchant_id: cfg.merchantId,
    tran_id: params.tranId,
    amount: amountStr,
    items: encodedItems,
    shipping: '',
    firstname,
    lastname,
    email: '',
    phone: cleanPhone,
    type: 'purchase',
    payment_option: paymentOption,
    return_url: encodedReturnUrl,
    cancel_url: '',
    continue_success_url: params.continueSuccessUrl,
    return_deeplink: '',
    currency: params.currency,
    custom_fields: '',
    return_params: returnParams,
    payout: '',
    lifetime,
  }

  const hash = await hmacSha512Base64(cfg.apiKey, buildPayWayPurchaseHashInput(hashFields))

  const fd = new FormData()
  fd.append('req_time', hashFields.req_time)
  fd.append('merchant_id', hashFields.merchant_id)
  fd.append('tran_id', hashFields.tran_id)
  fd.append('amount', hashFields.amount)
  fd.append('items', hashFields.items || '')
  fd.append('firstname', hashFields.firstname || '')
  fd.append('lastname', hashFields.lastname || '')
  if (cleanPhone)
    fd.append('phone', cleanPhone)
  fd.append('type', hashFields.type || 'purchase')
  fd.append('payment_option', paymentOption)
  fd.append('return_url', encodedReturnUrl)
  fd.append('continue_success_url', params.continueSuccessUrl)
  fd.append('currency', params.currency)
  if (returnParams)
    fd.append('return_params', returnParams)
  fd.append('lifetime', lifetime)
  fd.append('hash', hash)

  const res = await fetchImpl(purchaseUrl, {
    method: 'POST',
    body: fd,
  })

  const rawText = await res.text()
  let parsed: Record<string, any> | null = null
  try {
    parsed = JSON.parse(rawText) as Record<string, any>
  }
  catch {
    parsed = null
  }

  if (!parsed) {
    return {
      ok: false,
      code: String(res.status),
      message: 'ABA PayWay returned an unexpected non-JSON response.',
      httpStatus: res.status,
      raw: null,
    }
  }

  const statusCode = typeof parsed.status === 'object' && parsed.status !== null
    ? String(parsed.status.code ?? '')
    : String(parsed.status ?? '')
  const qrString = String(parsed.qrString ?? parsed.qr_string ?? '').trim()
  const qrImageRaw = parsed.qrImage ?? parsed.qr_image ?? null
  const qrImage = typeof qrImageRaw === 'string' && qrImageRaw.trim() ? qrImageRaw.trim() : null
  const deeplinkRaw = parsed.abapay_deeplink ?? parsed.abapayDeeplink ?? null
  const abapayDeeplink = typeof deeplinkRaw === 'string' && deeplinkRaw.trim() ? deeplinkRaw.trim() : null

  if (!res.ok || (statusCode !== '00' && statusCode !== '0') || !qrString) {
    const errMsg = (typeof parsed.status === 'object' && parsed.status?.message)
      || (Array.isArray(parsed.description) ? parsed.description.join(', ') : parsed.description)
      || 'Failed to generate ABA PayWay QR'

    return {
      ok: false,
      code: statusCode || String(res.status),
      message: String(errMsg),
      httpStatus: res.status,
      raw: parsed,
    }
  }

  return {
    ok: true,
    qrString,
    qrImage,
    abapayDeeplink,
    appStoreUrl: typeof parsed.app_store === 'string' ? parsed.app_store : null,
    playStoreUrl: typeof parsed.play_store === 'string' ? parsed.play_store : null,
    raw: parsed,
  }
}

export async function checkPayWayTransaction(
  cfg: AbaPayWayConfig,
  tranId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PayWayCheckResult> {
  const { checkTransactionUrl } = resolvePayWayEndpoints(cfg.apiUrl)
  const reqTime = formatPayWayReqTime()
  const hash = await hmacSha512Base64(
    cfg.apiKey,
    buildPayWayCheckHashInput(reqTime, cfg.merchantId, tranId),
  )

  const res = await fetchImpl(checkTransactionUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      req_time: reqTime,
      merchant_id: cfg.merchantId,
      tran_id: tranId,
      hash,
    }),
  })

  const rawText = await res.text()
  let parsed: Record<string, any>
  try {
    parsed = JSON.parse(rawText) as Record<string, any>
  }
  catch {
    throw new Error(`Invalid ABA PayWay check-transaction response (${res.status})`)
  }

  const rootCode = String(parsed?.status?.code ?? '')
  // ABA returns status.code = 6 ("tran_id not found") while a newly created KHQR has not been paid yet.
  if (rootCode === '6' || rootCode === '11') {
    return {
      state: 'pending',
      transactionId: null,
      totalAmount: 0,
      currency: '',
      apv: null,
      bankRef: null,
      payerAccount: null,
      paymentType: null,
      transactionDate: null,
      raw: parsed,
    }
  }

  if (!res.ok || (rootCode !== '00' && rootCode !== '0')) {
    throw new Error(`ABA PayWay check-transaction error (HTTP ${res.status}, code ${rootCode || 'unknown'})`)
  }

  const data = parsed.data && typeof parsed.data === 'object'
    ? (parsed.data as Record<string, any>)
    : null

  if (!data) {
    return {
      state: 'pending',
      transactionId: null,
      totalAmount: 0,
      currency: '',
      apv: null,
      bankRef: null,
      payerAccount: null,
      paymentType: null,
      transactionDate: null,
      raw: parsed,
    }
  }

  const transactionId = data.transaction_id ? String(data.transaction_id).trim() : null
  if (transactionId && transactionId !== tranId) {
    throw new Error('ABA PayWay response transaction_id mismatch')
  }

  const paymentStatus = String(data.payment_status ?? '').trim().toUpperCase()
  const paymentStatusCode = data.payment_status_code

  let state: PayWayCheckResult['state'] = 'pending'
  if ((paymentStatusCode === 0 || paymentStatusCode === '0') && paymentStatus === 'APPROVED') {
    state = 'approved'
  }
  else if (paymentStatus === 'CANCELLED') {
    state = 'cancelled'
  }
  else if (paymentStatus === 'DECLINED' || paymentStatus === 'REFUNDED' || paymentStatusCode === 4 || paymentStatusCode === '4') {
    state = 'declined'
  }

  const totalAmount = Number(data.total_amount ?? data.payment_amount ?? data.original_amount ?? 0)
  const currency = String(data.payment_currency ?? data.original_currency ?? '').trim().toUpperCase()

  return {
    state,
    transactionId,
    totalAmount: Number.isFinite(totalAmount) ? totalAmount : 0,
    currency,
    apv: data.apv ? String(data.apv) : null,
    bankRef: data.bank_ref ? String(data.bank_ref) : null,
    payerAccount: data.payer_account ? String(data.payer_account) : null,
    paymentType: data.payment_type ? String(data.payment_type) : null,
    transactionDate: data.transaction_date ? String(data.transaction_date) : null,
    raw: parsed,
  }
}
