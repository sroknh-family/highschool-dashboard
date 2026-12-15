import { createPayWayCheckoutSchema } from '#shared/schemas/payway'
import { createStudentPayWayCheckout, resolvePayWayConfigFromRuntime } from '~~/server/services/payway.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  enforceRateLimit(event, 'payway-checkout', 15, 10 * 60 * 1000)

  const user = await requireUser(event, { roles: ['student'] })
  const body = await parseBody(event, createPayWayCheckoutSchema)
  const paywayCfg = resolvePayWayConfigFromRuntime(useRuntimeConfig(event) as unknown as Record<string, unknown>)

  if (!paywayCfg) {
    throw createError({ statusCode: 503, message: 'ABA PayWay online payment is not configured yet.' })
  }

  return createStudentPayWayCheckout(
    createSupabaseAdmin(event),
    paywayCfg,
    user.userId,
    body,
  )
})
