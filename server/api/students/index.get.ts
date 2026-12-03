import { listStudents } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const query = getQuery(event)
  return listStudents(createSupabaseAdmin(event), String(query.q || ''))
})
