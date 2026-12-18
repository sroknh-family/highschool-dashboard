import { listClassSessionOverrides } from '../../../services/classOverrides.service'
import { getStudentClassIdsForUser } from '../../../services/students.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const supabase = createSupabaseAdmin(event)
  const allowedClassIds = user.role === 'admin'
    ? null
    : await getStudentClassIdsForUser(supabase, user.userId)

  return listClassSessionOverrides(supabase, { allowedClassIds })
})
