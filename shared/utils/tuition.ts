import type { PaymentStatus } from '#shared/types/domain'
import { normalizeClassCurrency } from './classUtils'

export const DEFAULT_EXCHANGE_RATE_KHR = 4100

export function roundCurrency(value: number): number {
  const safe = Number.isFinite(value) ? value : 0
  return Number(safe.toFixed(2))
}

export function convertCurrencyAmount(
  amount: number,
  fromCurrency: string | null | undefined,
  toCurrency: string | null | undefined,
  exchangeRateKhr = DEFAULT_EXCHANGE_RATE_KHR,
): number {
  const safeAmount = Number.isFinite(amount) ? amount : 0
  const from = normalizeClassCurrency(fromCurrency)
  const to = normalizeClassCurrency(toCurrency)
  if (from === to)
    return roundCurrency(safeAmount)

  const safeRate = Number.isFinite(exchangeRateKhr) && exchangeRateKhr > 0
    ? exchangeRateKhr
    : DEFAULT_EXCHANGE_RATE_KHR

  if (from === 'USD' && to === 'KHR')
    return Math.round(safeAmount * safeRate)
  if (from === 'KHR' && to === 'USD')
    return roundCurrency(safeAmount / safeRate)
  return roundCurrency(safeAmount)
}

export function sumClassesTuition(
  classes: ReadonlyArray<{ price: number, currency?: string | null }>,
  opts: { fallbackCurrency?: string, exchangeRateKhr?: number } = {},
): { total: number, currency: string, convertedAny: boolean } {
  const targetCurrency = classes.length > 0
    ? normalizeClassCurrency(classes[0]?.currency)
    : normalizeClassCurrency(opts.fallbackCurrency || 'USD')

  const safeRate = Number.isFinite(opts.exchangeRateKhr) && (opts.exchangeRateKhr ?? 0) > 0
    ? Number(opts.exchangeRateKhr)
    : DEFAULT_EXCHANGE_RATE_KHR

  let total = 0
  let convertedAny = false

  for (const cls of classes) {
    const rawPrice = Math.max(0, Number(cls.price) || 0)
    const srcCurrency = normalizeClassCurrency(cls.currency)
    if (srcCurrency !== targetCurrency) {
      convertedAny = true
      total += convertCurrencyAmount(rawPrice, srcCurrency, targetCurrency, safeRate)
    }
    else {
      total += rawPrice
    }
  }

  return {
    total: targetCurrency === 'KHR' ? Math.round(total) : roundCurrency(total),
    currency: targetCurrency,
    convertedAny,
  }
}

export interface EffectiveTuitionInput {
  classPrice: number
  customFeeOverride?: number | null
  discountAmount?: number | null
  adjustmentAmount?: number | null
  isFreeTuition?: boolean
}

export interface EffectiveTuitionResult {
  baseAmount: number
  discountAmount: number
  adjustmentAmount: number
  netAmount: number
  waived: boolean
}

export function calculateEffectiveTuition(input: EffectiveTuitionInput): EffectiveTuitionResult {
  const rawBase = input.customFeeOverride !== null && input.customFeeOverride !== undefined
    ? Number(input.customFeeOverride)
    : Number(input.classPrice)
  const baseAmount = Math.max(0, roundCurrency(Number.isFinite(rawBase) ? rawBase : 0))
  const discountAmount = Math.max(0, roundCurrency(Number(input.discountAmount) || 0))
  const adjustmentAmount = roundCurrency(Number(input.adjustmentAmount) || 0)

  if (input.isFreeTuition) {
    return {
      baseAmount,
      discountAmount,
      adjustmentAmount,
      netAmount: 0,
      waived: true,
    }
  }

  const netAmount = Math.max(0, roundCurrency(baseAmount - discountAmount + adjustmentAmount))
  return {
    baseAmount,
    discountAmount,
    adjustmentAmount,
    netAmount,
    waived: false,
  }
}

export function computeDueDate(month: string, dueDay = 5): string {
  const num = Number(dueDay)
  const clamped = Math.min(28, Math.max(1, Number.isFinite(num) ? Math.trunc(num) : 5))
  return `${month}-${String(clamped).padStart(2, '0')}`
}

export function isPaymentOverdue(
  status: PaymentStatus,
  dueDate: string | null | undefined,
  todayIso = new Date().toISOString().slice(0, 10),
): boolean {
  if (!dueDate)
    return false
  if (status !== 'unpaid' && status !== 'partial' && status !== 'overdue')
    return false
  return todayIso > dueDate
}

export function formatStudentCode(year: number, seq: number): string {
  const safeYear = Math.max(2000, Math.trunc(year))
  const safeSeq = Math.max(1, Math.trunc(seq))
  return `STU-${safeYear}-${String(safeSeq).padStart(4, '0')}`
}

export function formatReceiptNumber(month: string, seq: number): string {
  const cleanMonth = month.replace('-', '').slice(0, 6)
  const safeSeq = Math.max(1, Math.trunc(seq))
  return `RCP-${cleanMonth}-${String(safeSeq).padStart(4, '0')}`
}

export function getLastNMonths(endMonth: string, count: number): string[] {
  const match = /^(\d{4})-(\d{2})$/.exec(endMonth)
  if (!match)
    return []
  const year = Number(match[1])
  const month = Number(match[2])
  const months: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1))
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  return months
}
