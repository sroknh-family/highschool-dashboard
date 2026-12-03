import { deleteScheduleSlot } from '../../services/schedule.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  return deleteScheduleSlot(createSupabaseAdmin(event), id)
})
