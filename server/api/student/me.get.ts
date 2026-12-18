import { resolvePayWayConfigFromRuntime } from '../../services/payway.service'
import { getStudentPortalMe } from '../../services/studentPortal.service'
import { resolvePayWayEndpoints } from '../../utils/abaPayway'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['student'] })
  const paywayCfg = resolvePayWayConfigFromRuntime(useRuntimeConfig(event) as unknown as Record<string, unknown>, event)

  return getStudentPortalMe(createSupabaseAdmin(event), user.userId, {
    paywayEnabled: Boolean(paywayCfg),
    paywaySandbox: paywayCfg ? resolvePayWayEndpoints(paywayCfg.apiUrl, paywayCfg.paywayEnv).isSandbox : false,
  })
})
