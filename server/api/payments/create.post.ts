import { createCardPaymentSchema } from '#shared/schemas/payway'
import { createCardPaymentCheckout, resolvePayWayConfigFromRuntime } from '~~/server/services/payway.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  enforceRateLimit(event, 'payway-create', 15, 10 * 60 * 1000)

  const user = await requireUser(event, { roles: ['student', 'admin'] })
  const body = await parseBody(event, createCardPaymentSchema)
  const runtimeCfg = useRuntimeConfig(event)
  const paywayCfg = resolvePayWayConfigFromRuntime(runtimeCfg as unknown as Record<string, unknown>, event)

  if (!paywayCfg) {
    throw createError({ statusCode: 503, message: 'ABA PayWay online payment is not configured yet.' })
  }

  const supabase = createSupabaseAdmin(event)
  return createCardPaymentCheckout(supabase, paywayCfg, {
    callerUserId: user.userId,
    callerRole: user.role === 'admin' ? 'admin' : 'student',
    studentId: body.studentId,
    classId: body.classId,
    billingMonth: body.billingMonth,
    amount: body.amount,
  })
})
