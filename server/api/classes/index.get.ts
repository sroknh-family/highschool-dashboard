import { listClasses } from '../../services/classes.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  const query = getQuery(event)
  return listClasses(createSupabaseAdmin(event), {
    activeOnly: user.role !== 'admin',
    q: query.q ? String(query.q) : undefined,
  })
})
