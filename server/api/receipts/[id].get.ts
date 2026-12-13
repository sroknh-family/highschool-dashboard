import { getReceiptById } from '../../services/receipts.service'

export default defineEventHandler(async (event) => {
  const user = await requireUser(event, { roles: ['admin', 'student'] })
  const receiptId = parseUuidParam(event, 'id')
  return getReceiptById(createSupabaseAdmin(event), receiptId, {
    studentAppUserId: user.role === 'student' ? user.userId : undefined,
  })
})
