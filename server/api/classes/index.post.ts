import { createClassSchema } from '#shared/schemas/classes'
import { createClass } from '../../services/classes.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createClassSchema)
  const res = await createClass(createSupabaseAdmin(event), body)
  publishRealtimeTopics(event, ['classes', 'documents', 'students', 'payments'])
  return res
})
