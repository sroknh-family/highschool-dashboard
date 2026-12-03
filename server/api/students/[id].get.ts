import { getStudentDetail } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  return getStudentDetail(createSupabaseAdmin(event), studentId)
})
