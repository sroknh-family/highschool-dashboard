import { listSchedule } from '../../services/schedule.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin', 'student'] })
  return listSchedule(createSupabaseAdmin(event))
})
