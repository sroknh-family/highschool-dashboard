import { getPublicSchoolBranding } from '../../services/settings.service'

export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'public-settings', 60, 60 * 1000)
  return getPublicSchoolBranding(createSupabaseAdmin(event))
})
