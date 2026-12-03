import { updateStudentSchema } from '#shared/schemas/students'
import { updateStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateStudentSchema)
  return updateStudent(createSupabaseAdmin(event), studentId, body)
})
