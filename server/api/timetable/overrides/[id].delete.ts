import { deleteClassSessionOverride } from '../../../services/classOverrides.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const res = await deleteClassSessionOverride(createSupabaseAdmin(event), id)
  publishRealtimeTopics(event, ['classes'])
  return res
})
