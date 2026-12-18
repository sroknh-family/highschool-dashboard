import { deleteStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const deleteLinkedUser = query.deleteUser === '1' || query.deleteUser === 'true'
  const res = await deleteStudent(createSupabaseAdmin(event), studentId, {
    deleteLinkedUser,
    currentUserId: currentUser.userId,
  })
  publishRealtimeTopics(event, ['students', 'payments', 'approvals', 'classes'], {
    targetUserId: res.deletedUserId || res.previousUserId,
    authChanged: Boolean(res.deletedUserId),
  })
  return res
})
