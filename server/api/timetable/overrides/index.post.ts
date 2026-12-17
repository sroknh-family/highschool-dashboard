import { upsertClassOverrideSchema } from '#shared/schemas/timetable'
import { upsertClassSessionOverride } from '../../../services/classOverrides.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, upsertClassOverrideSchema)
  const saved = await upsertClassSessionOverride(createSupabaseAdmin(event), user.userId, body)
  publishRealtimeTopics(event, ['classes', 'announcements'])
  return saved
})
