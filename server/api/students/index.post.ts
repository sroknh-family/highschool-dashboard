import { createStudentSchema } from '#shared/schemas/students'
import { createStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createStudentSchema)
  return createStudent(createSupabaseAdmin(event), body)
})
