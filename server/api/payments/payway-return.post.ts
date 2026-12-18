import { payWayTranIdSchema } from '#shared/schemas/payway'
import { resolvePayWayConfigFromRuntime, verifyPaymentForCaller } from '~~/server/services/payway.service'

export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'payway-return', 120, 60 * 1000)

  const runtimeCfg = useRuntimeConfig(event)
  const paywayCfg = resolvePayWayConfigFromRuntime(runtimeCfg as unknown as Record<string, unknown>, event)
  if (!paywayCfg) {
    throw createError({ statusCode: 503, message: 'ABA PayWay is not configured.' })
  }

  const rawBody = (await readRawBody(event, 'utf-8')) || ''
  const sigHeader = getHeader(event, 'x-payway-hmac-sha512')
  if (sigHeader) {
    const validSig = await verifyPayWayWebhookSignature(rawBody, sigHeader, paywayCfg.apiKey)
    if (!validSig) {
      throw createError({ statusCode: 401, message: 'Invalid PayWay callback signature' })
    }
  }

  // Never trust status or amount from callback body — read only tran_id and verify directly with PayWay
  let rawTranId: unknown = getQuery(event).tran_id ?? ''
  if (!rawTranId && rawBody) {
    try {
      const json = JSON.parse(rawBody) as { tran_id?: unknown }
      rawTranId = json?.tran_id ?? ''
    }
    catch {
      const form = new URLSearchParams(rawBody)
      rawTranId = form.get('tran_id') ?? ''
    }
  }

  const parsedTranId = payWayTranIdSchema.safeParse(rawTranId)
  if (!parsedTranId.success) {
    throw createError({ statusCode: 400, message: 'Missing or invalid tran_id in PayWay callback' })
  }

  const supabase = createSupabaseAdmin(event)
  const result = await verifyPaymentForCaller(supabase, paywayCfg, {
    tranId: parsedTranId.data,
    source: 'callback',
  })

  if (result.settledNow) {
    publishRealtimeTopics(event, ['payments', 'students'], {
      targetUserId: result.notificationContext?.appUserId ?? null,
    })
    if (result.notificationContext) {
      runInBackground(event, notifyPayWaySettlement(runtimeCfg.telegramBotToken, supabase, result.notificationContext))
    }
  }

  return {
    ok: true,
    paymentId: result.dto.paymentId,
    tranId: parsedTranId.data,
    status: result.dto.status,
  }
})
