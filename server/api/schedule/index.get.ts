import { listSchedule } from '../../services/schedule.service'

export default defineEventHandler(async (event) => {
  await requireUser(event)
  return listSchedule(createSupabaseAdmin(event))
})
