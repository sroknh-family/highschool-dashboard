import { deleteClass } from '../../services/classes.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  return deleteClass(createSupabaseAdmin(event), id)
})
