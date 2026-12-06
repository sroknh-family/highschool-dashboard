import { createScheduleSchema } from '#shared/schemas/schedule'
import { createScheduleSlot } from '../../services/schedule.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createScheduleSchema)
  const res = await createScheduleSlot(createSupabaseAdmin(event), body)
  publishRealtimeTopics(event, ['schedule'])
  return res
})
