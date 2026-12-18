import { z } from 'zod'

export const createPayWayCheckoutSchema = z.object({
  month: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be YYYY-MM').optional(),
  amount: z.number().finite().positive('Amount must be greater than 0').max(50_000_000).optional(),
  forceNew: z.boolean().optional(),
})

export const payWayTranIdSchema = z.string()
  .trim()
  .min(6, 'Invalid transaction ID')
  .max(20, 'Invalid transaction ID')
  .regex(/^[\w-]+$/, 'Invalid transaction ID format')

export const createCardPaymentSchema = z.object({
  studentId: z.string().uuid('Invalid student ID').optional(),
  classId: z.string().uuid('Invalid class ID').nullable().optional(),
  billingMonth: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Billing month must be YYYY-MM').optional(),
  amount: z.number().finite().positive('Amount must be greater than 0').max(50_000_000).optional(),
})

export const verifyCardPaymentSchema = z.object({
  paymentId: z.string().uuid('Invalid payment ID').optional(),
  tranId: payWayTranIdSchema.optional(),
}).refine(v => Boolean(v.paymentId || v.tranId), {
  message: 'Either paymentId or tranId is required',
})

export type CreatePayWayCheckoutInput = z.infer<typeof createPayWayCheckoutSchema>
export type CreateCardPaymentInput = z.infer<typeof createCardPaymentSchema>
export type VerifyCardPaymentInput = z.infer<typeof verifyCardPaymentSchema>
