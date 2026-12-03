import type { PaymentStatus } from '#shared/types/domain'
import { z } from 'zod'

export const paymentMonthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'Invalid month (YYYY-MM)')

export const upsertPaymentSchema = z.object({
  studentId: z.string().uuid('Invalid student ID'),
  month: paymentMonthSchema,
  amount: z.number().min(0).max(100000),
  paidAmount: z.number().min(0).max(100000).optional(),
  currency: z.string().trim().min(1).max(10).default('USD'),
  status: z.enum(['paid', 'partial', 'unpaid']).optional(),
  note: z.string().trim().max(300).nullable().optional(),
})

export type UpsertPaymentInput = z.infer<typeof upsertPaymentSchema>

/**
 * Derive consistent { amount, paidAmount, remaining, status } from either an
 * explicit `paidAmount` or a target `status` ('paid' / 'unpaid').
 */
export function resolvePaymentState(
  amount: number,
  paidAmount?: number,
  status?: PaymentStatus,
): {
  amount: number
  paidAmount: number
  remaining: number
  status: PaymentStatus
} {
  const safeAmount = Math.max(0, Number(amount.toFixed(2)))

  if (paidAmount !== undefined) {
    const safePaid = Math.max(0, Number(paidAmount.toFixed(2)))
    const resolvedStatus: PaymentStatus
      = safePaid <= 0
        ? (safeAmount === 0 && status === 'paid' ? 'paid' : 'unpaid')
        : safePaid >= safeAmount
          ? 'paid'
          : 'partial'
    const remaining = Math.max(0, Number((safeAmount - safePaid).toFixed(2)))
    return {
      amount: safeAmount,
      paidAmount: safePaid,
      remaining,
      status: resolvedStatus,
    }
  }

  if (status === 'paid') {
    return {
      amount: safeAmount,
      paidAmount: safeAmount,
      remaining: 0,
      status: 'paid',
    }
  }

  return {
    amount: safeAmount,
    paidAmount: 0,
    remaining: safeAmount,
    status: 'unpaid',
  }
}
