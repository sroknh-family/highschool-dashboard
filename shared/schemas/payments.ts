import { z } from 'zod'

export const paymentMonthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'Invalid month (YYYY-MM)')

export const upsertPaymentSchema = z.object({
  studentId: z.string().uuid('Invalid student ID'),
  month: paymentMonthSchema,
  amount: z.number().min(0).max(100000),
  currency: z.string().trim().min(1).max(10).default('USD'),
  status: z.enum(['paid', 'unpaid']),
  note: z.string().trim().max(300).nullable().optional(),
})

export type UpsertPaymentInput = z.infer<typeof upsertPaymentSchema>
