import { updateSchoolSettingsSchema } from '#shared/schemas/settings'
import { updateSchoolSettings } from '../../services/settings.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, updateSchoolSettingsSchema)
  const res = await updateSchoolSettings(createSupabaseAdmin(event), body)
  publishRealtimeTopics(event, ['settings'])
  return res
})
