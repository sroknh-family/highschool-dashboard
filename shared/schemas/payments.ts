import type { PaymentStatus } from '#shared/types/domain'
import { z } from 'zod'

export const paymentMonthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'Invalid month (YYYY-MM)')
export const paymentMethodSchema = z.enum(['cash', 'bank_transfer', 'khqr', 'card'])
export const paymentStatusSchema = z.enum(['paid', 'partial', 'unpaid', 'overdue', 'waived'])

export const upsertPaymentSchema = z.object({
  studentId: z.string().uuid('Invalid student ID'),
  month: paymentMonthSchema,
  amount: z.number().min(0).max(50_000_000),
  paidAmount: z.number().min(0).max(50_000_000).optional(),
  baseAmount: z.number().min(0).max(50_000_000).optional(),
  discountAmount: z.number().min(0).max(50_000_000).optional(),
  adjustmentAmount: z.number().min(-50_000_000).max(50_000_000).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid due date (YYYY-MM-DD)').nullable().optional(),
  paymentMethod: paymentMethodSchema.optional().default('cash'),
  paymentDate: z.string().trim().max(64).nullable().optional(),
  referenceNo: z.string().trim().max(120).nullable().optional(),
  currency: z.string().trim().min(1).max(10).default('USD'),
  status: paymentStatusSchema.optional(),
  note: z.string().trim().max(300).nullable().optional(),
})

export const generateInvoicesSchema = z.object({
  month: paymentMonthSchema,
})

export type UpsertPaymentInput = z.infer<typeof upsertPaymentSchema>
export type GenerateInvoicesInput = z.infer<typeof generateInvoicesSchema>

/**
 * Derive consistent { amount, paidAmount, remaining, status } from either an
 * explicit `paidAmount` or a target `status` ('paid' / 'unpaid' / 'waived' / 'overdue').
 */
export function resolvePaymentState(
  amount: number,
  paidAmount?: number,
  status?: PaymentStatus,
  opts?: { dueDate?: string | null, today?: string },
): {
  amount: number
  paidAmount: number
  remaining: number
  status: PaymentStatus
} {
  if (status === 'waived') {
    return {
      amount: 0,
      paidAmount: 0,
      remaining: 0,
      status: 'waived',
    }
  }

  const safeAmount = Math.max(0, Number(amount.toFixed(2)))
  const todayIso = opts?.today ?? new Date().toISOString().slice(0, 10)
  const isPastDue = Boolean(opts?.dueDate && todayIso > opts.dueDate)

  if (paidAmount !== undefined) {
    const safePaid = Math.max(0, Number(paidAmount.toFixed(2)))
    const remaining = Math.max(0, Number((safeAmount - safePaid).toFixed(2)))
    let resolvedStatus: PaymentStatus
    if (safePaid <= 0) {
      if (safeAmount === 0 && status === 'paid')
        resolvedStatus = 'paid'
      else
        resolvedStatus = isPastDue ? 'overdue' : 'unpaid'
    }
    else if (safePaid >= safeAmount) {
      resolvedStatus = 'paid'
    }
    else {
      resolvedStatus = isPastDue ? 'overdue' : 'partial'
    }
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
    status: isPastDue ? 'overdue' : 'unpaid',
  }
}
