import type { AdminSummaryDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getPaymentsByMonth } from './payments.service'

export async function getAdminSummary(supabase: SupabaseClient): Promise<AdminSummaryDTO> {
  const currentMonth = new Date().toISOString().slice(0, 7)

  const [monthPayments, pendingRes, announcementRes] = await Promise.all([
    getPaymentsByMonth(supabase, currentMonth),
    supabase.from('app_users').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase
      .from('announcements')
      .select('id, title, body, pinned, created_at')
      .eq('published', true)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const unpaidAlerts = monthPayments.items
    .filter(item => (item.status === 'unpaid' || item.status === 'partial') && item.remaining > 0)
    .sort((a, b) => {
      if (a.status !== b.status)
        return a.status === 'unpaid' ? -1 : 1
      return b.remaining - a.remaining
    })
    .map(item => ({
      studentId: item.studentId,
      fullName: item.fullName,
      contact: item.contact,
      classInfo: item.classInfo,
      currency: item.currency,
      amount: item.amount,
      paidAmount: item.paidAmount,
      remaining: item.remaining,
      status: item.status,
    }))

  return {
    currentMonth,
    totalActiveStudents: monthPayments.items.length,
    monthlyTotalExpected: monthPayments.monthlyTotalExpected,
    monthlyTotalPaid: monthPayments.monthlyTotalPaid,
    monthlyTotalRemaining: monthPayments.monthlyTotalRemaining,
    paidCount: monthPayments.paidCount,
    partialCount: monthPayments.partialCount,
    unpaidCount: monthPayments.unpaidCount,
    alertCount: unpaidAlerts.length,
    unpaidAlerts,
    pendingApprovals: pendingRes.count ?? 0,
    latestAnnouncement: announcementRes.data ?? null,
  }
}
