import { verifyCardPaymentSchema } from '#shared/schemas/payway'
import { resolvePayWayConfigFromRuntime, verifyPaymentForCaller } from '~~/server/services/payway.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  enforceRateLimit(event, 'payway-verify', 30, 60 * 1000)

  const user = await requireUser(event, { roles: ['student', 'admin'] })
  const body = await parseBody(event, verifyCardPaymentSchema)
  const runtimeCfg = useRuntimeConfig(event)
  const paywayCfg = resolvePayWayConfigFromRuntime(runtimeCfg as unknown as Record<string, unknown>, event)

  if (!paywayCfg) {
    throw createError({ statusCode: 503, message: 'ABA PayWay online payment is not configured yet.' })
  }

  const supabase = createSupabaseAdmin(event)
  const result = await verifyPaymentForCaller(supabase, paywayCfg, {
    paymentId: body.paymentId,
    tranId: body.tranId,
    callerUserId: user.userId,
    callerRole: user.role === 'admin' ? 'admin' : 'student',
    source: 'verify',
  })

  if (result.settledNow) {
    publishRealtimeTopics(event, ['payments', 'students'], {
      targetUserId: result.notificationContext?.appUserId ?? null,
    })
    if (result.notificationContext) {
      runInBackground(event, notifyPayWaySettlement(runtimeCfg.telegramBotToken, supabase, result.notificationContext))
    }
  }

  return result.dto
})
