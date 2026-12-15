import { updateStudentSelfProfileSchema } from '#shared/schemas/students'
import { updateStudentSelfProfile } from '~~/server/services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['student'] })
  const body = await parseBody(event, updateStudentSelfProfileSchema)
  const supabase = createSupabaseAdmin(event)

  const updated = await updateStudentSelfProfile(supabase, user.userId, body)
  publishRealtimeTopics(event, ['students', 'approvals'])
  return updated
})
