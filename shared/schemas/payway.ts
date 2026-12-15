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

export type CreatePayWayCheckoutInput = z.infer<typeof createPayWayCheckoutSchema>
