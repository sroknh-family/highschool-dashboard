import type { AttendanceStatus, PaymentStatus } from '#shared/types/domain'

export function roundCurrency(value: number): number {
  const safe = Number.isFinite(value) ? value : 0
  return Number(safe.toFixed(2))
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

export function calculateAttendanceStats(records: ReadonlyArray<{ status: AttendanceStatus }>): {
  present: number
  late: number
  absent: number
  total: number
  rate: number
} {
  let present = 0
  let late = 0
  let absent = 0
  for (const r of records) {
    if (r.status === 'present')
      present++
    else if (r.status === 'late')
      late++
    else if (r.status === 'absent')
      absent++
  }
  const total = present + late + absent
  const rate = total === 0 ? 0 : Number((((present + late) / total) * 100).toFixed(1))
  return { present, late, absent, total, rate }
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
