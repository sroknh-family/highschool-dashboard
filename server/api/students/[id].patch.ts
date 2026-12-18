import { updateStudentSchema } from '#shared/schemas/students'
import { updateStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateStudentSchema)
  const supabase = createSupabaseAdmin(event)
  const { data: prev } = await supabase
    .from('students')
    .select('app_user_id')
    .eq('id', studentId)
    .maybeSingle()

  const res = await updateStudent(supabase, studentId, body)
  const nextUserId = (res as { app_user_id?: string | null }).app_user_id ?? null
  const prevUserId = (prev as { app_user_id?: string | null } | null)?.app_user_id ?? null
  const targetUserIds = [...new Set([prevUserId, nextUserId].filter((uid): uid is string => Boolean(uid)))]

  publishRealtimeTopics(event, ['students', 'payments', 'approvals', 'classes', 'documents', 'announcements'], {
    targetUserIds: targetUserIds.length > 0 ? targetUserIds : null,
  })
  return res
})
