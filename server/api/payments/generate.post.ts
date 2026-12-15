import { generateInvoicesSchema } from '#shared/schemas/payments'
import { generateMonthlyInvoices } from '../../services/payments.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, generateInvoicesSchema)
  const supabase = createSupabaseAdmin(event)
  const res = await generateMonthlyInvoices(supabase, body.month, {
    recordedById: user.userId,
  })

  let targetUserIds: string[] = []
  if (res.createdCount > 0) {
    try {
      const { data: linkedStudents } = await supabase
        .from('students')
        .select('app_user_id')
        .eq('active', true)
        .not('app_user_id', 'is', null)
      targetUserIds = (linkedStudents ?? [])
        .map(s => s.app_user_id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    }
    catch {
      targetUserIds = []
    }
  }

  publishRealtimeTopics(event, ['payments'], targetUserIds.length > 0 ? { targetUserIds } : {})
  return res
})
