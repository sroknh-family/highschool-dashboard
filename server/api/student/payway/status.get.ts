import { payWayTranIdSchema } from '#shared/schemas/payway'
import { resolvePayWayConfigFromRuntime, verifyAndSettlePayWayTransaction } from '~~/server/services/payway.service'

export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'payway-status', 60, 60 * 1000)

  const user = await requireUser(event, { roles: ['student'] })
  const query = getQuery(event)
  const parsedTranId = payWayTranIdSchema.safeParse(query.tranId)
  if (!parsedTranId.success) {
    throw createError({ statusCode: 400, message: parsedTranId.error.issues[0]?.message || 'Invalid transaction ID' })
  }

  const runtimeCfg = useRuntimeConfig(event)
  const paywayCfg = resolvePayWayConfigFromRuntime(runtimeCfg as unknown as Record<string, unknown>, event)
  if (!paywayCfg) {
    throw createError({ statusCode: 503, message: 'ABA PayWay online payment is not configured yet.' })
  }

  const supabase = createSupabaseAdmin(event)
  const result = await verifyAndSettlePayWayTransaction(supabase, paywayCfg, parsedTranId.data, {
    appUserId: user.userId,
  })

  if (result.settledNow) {
    publishRealtimeTopics(event, ['payments', 'students'], { targetUserId: user.userId })
    if (result.notificationContext) {
      runInBackground(event, notifyPayWaySettlement(runtimeCfg.telegramBotToken, supabase, result.notificationContext))
    }
  }

  return result.dto
})
