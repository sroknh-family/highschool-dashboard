import { createPayWayCheckoutSchema } from '#shared/schemas/payway'
import { createStudentPayWayCheckout, resolvePayWayConfigFromRuntime } from '~~/server/services/payway.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  enforceRateLimit(event, 'payway-checkout', 15, 10 * 60 * 1000)

  const user = await requireUser(event, { roles: ['student'] })
  const body = await parseBody(event, createPayWayCheckoutSchema)
  const runtimeCfg = useRuntimeConfig(event)
  const paywayCfg = resolvePayWayConfigFromRuntime(runtimeCfg as unknown as Record<string, unknown>, event)

  if (!paywayCfg) {
    throw createError({ statusCode: 503, message: 'ABA PayWay online payment is not configured yet.' })
  }

  const supabase = createSupabaseAdmin(event)
  return createStudentPayWayCheckout(
    supabase,
    paywayCfg,
    user.userId,
    body,
    fetch,
    {
      onSettled: (notificationContext) => {
        publishRealtimeTopics(event, ['payments', 'students'], { targetUserId: user.userId })
        runInBackground(event, notifyPayWaySettlement(runtimeCfg.telegramBotToken, supabase, notificationContext))
      },
    },
  )
})
