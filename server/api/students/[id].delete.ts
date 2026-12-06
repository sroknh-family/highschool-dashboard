import { deleteStudent } from '../../services/students.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const currentUser = await requireUser(event, { roles: ['admin'] })
  const studentId = parseUuidParam(event, 'id')
  const query = getQuery(event)
  const deleteLinkedUser = query.deleteUser === '1' || query.deleteUser === 'true'
  return deleteStudent(createSupabaseAdmin(event), studentId, {
    deleteLinkedUser,
    currentUserId: currentUser.userId,
  })
})
