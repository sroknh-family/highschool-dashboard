import { createStudentSchema } from '#shared/schemas/students'
import { createStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createStudentSchema)
  const res = await createStudent(createSupabaseAdmin(event), body)
  const targetUserId = (res as { app_user_id?: string | null }).app_user_id ?? null
  publishRealtimeTopics(event, ['students', 'payments', 'approvals', 'classes'], targetUserId ? { targetUserId } : {})
  return res
})
