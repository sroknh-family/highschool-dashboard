import { getPublicSchoolBranding } from '../../services/settings.service'

export default defineEventHandler(async (event) => {
  return getPublicSchoolBranding(createSupabaseAdmin(event))
})
