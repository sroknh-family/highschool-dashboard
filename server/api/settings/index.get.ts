import { getSchoolSettings } from '../../services/settings.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const settings = await getSchoolSettings(createSupabaseAdmin(event))
  if (user.role !== 'admin') {
    return {
      ...settings,
      logo_storage_path: null,
      payment_qr_path: null,
      last_backup_at: null,
    }
  }
  return settings
})
