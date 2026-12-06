import { updateClassSchema } from '#shared/schemas/classes'
import { updateClass } from '../../services/classes.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateClassSchema)
  return updateClass(createSupabaseAdmin(event), id, body)
})
