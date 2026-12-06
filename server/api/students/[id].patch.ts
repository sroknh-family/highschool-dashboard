import { updateStudentSchema } from '#shared/schemas/students'
import { updateStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateStudentSchema)
  const res = await updateStudent(createSupabaseAdmin(event), studentId, body)
  publishRealtimeTopics(event, ['students', 'payments', 'approvals', 'classes', 'documents', 'announcements'], {
    targetUserId: (res as { app_user_id?: string | null }).app_user_id ?? null,
  })
  return res
})
