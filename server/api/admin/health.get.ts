import { getSystemHealth } from '../../services/health.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  setHeader(event, 'Cache-Control', 'no-store')
  const config = useRuntimeConfig(event)
  return getSystemHealth(createSupabaseAdmin(event), config as unknown as Record<string, unknown>)
})
