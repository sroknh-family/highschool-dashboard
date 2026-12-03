import { deleteStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  return deleteStudent(createSupabaseAdmin(event), studentId)
})
