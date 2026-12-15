import { deleteAppUser } from '../../services/approvals.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const targetUserId = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const deleteLinkedStudent = query.deleteStudent === '1' || query.deleteStudent === 'true'
  const res = await deleteAppUser(createSupabaseAdmin(event), currentUser.userId, targetUserId, { deleteLinkedStudent })
  publishRealtimeTopics(event, ['approvals', 'students', 'payments', 'classes'], {
    targetUserId,
    authChanged: true,
  })
  return res
})
