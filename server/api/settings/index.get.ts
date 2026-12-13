import { getSchoolSettings } from '../../services/settings.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin', 'student'] })
  return getSchoolSettings(createSupabaseAdmin(event))
})
