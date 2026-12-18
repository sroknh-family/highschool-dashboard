import type {
  AdminSummaryDTO,
  ClassPerformanceDTO,
  GradeDistributionDTO,
  LibraryPulseDTO,
  MonthlyRevenuePointDTO,
  PaymentMethod,
  PaymentMethodBreakdownDTO,
  PaymentStatus,
  RecentPaymentActivityDTO,
  ScheduleSlotDTO,
} from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CLASS_GRADES, formatClassDisplayName } from '#shared/constants/content'
import { convertCurrencyAmount, getLastNMonths, roundCurrency } from '#shared/utils/tuition'
import { listClassSummariesMap } from './classes.service'
import { getPaymentsByMonth } from './payments.service'
import { listLatestReceiptsByPaymentIds } from './receipts.service'
import { getSchoolSettings } from './settings.service'
import { fetchStudentClassIdsMap } from './studentClasses.service'

function isMissingSchemaError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || err.code === '42P01'
    || err.code === 'PGRST205'
    || /does not exist|schema cache|could not find the table/i.test(err.message || '')
}

function formatMonthShort(month: string): string {
  const [y, m] = month.split('-')
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, 1))
  return date.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' })
}

async function fetchStudentsForSummary(
  supabase: SupabaseClient,
  primaryRes: { data: Array<Record<string, any>> | null, error: { code?: string, message?: string } | null },
): Promise<Array<Record<string, any>>> {
  if (!primaryRes.error)
    return primaryRes.data ?? []

  if (!isMissingSchemaError(primaryRes.error))
    throw createError({ statusCode: 500, message: primaryRes.error.message })

  const selects = [
    'id, full_name, student_code, enrollment_date, active, created_at',
    'id, full_name, class_id, active, created_at',
    'id, full_name, active, created_at',
  ]

  for (const cols of selects) {
    const res = await supabase.from('students').select(cols)
    if (!res.error)
      return (res.data ?? []) as Array<Record<string, any>>
    if (!isMissingSchemaError(res.error))
      throw createError({ statusCode: 500, message: res.error.message })
  }

  return []
}

async function countPendingClassRequests(supabase: SupabaseClient): Promise<number> {
  try {
    const { count, error } = await supabase
      .from('class_enrollment_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
    if (error)
      return 0
    return count ?? 0
  }
  catch {
    return 0
  }
}

interface ActiveClassSummaryRow {
  id: string
  subject: string
  grade: string | null
  group_name: string | null
  schedule_time: string
  currency: string
}

async function fetchActiveClassesSafe(supabase: SupabaseClient): Promise<ActiveClassSummaryRow[]> {
  try {
    const primary = await supabase
      .from('classes')
      .select('id, subject, grade, group_name, schedule_time, currency')
      .eq('active', true)
      .order('created_at', { ascending: false })

    if (!primary.error) {
      return (primary.data ?? []).map(c => ({
        id: c.id,
        subject: c.subject,
        grade: c.grade ?? null,
        group_name: c.group_name ?? null,
        schedule_time: c.schedule_time || '',
        currency: c.currency || 'USD',
      }))
    }

    if (isMissingSchemaError(primary.error)) {
      const selects = [
        'id, subject, grade, schedule_time, currency',
        'id, subject, schedule_time, currency',
      ]
      for (const cols of selects) {
        const res = await supabase
          .from('classes')
          .select(cols)
          .eq('active', true)
          .order('created_at', { ascending: false })
        if (!res.error) {
          return ((res.data ?? []) as unknown as Array<Record<string, any>>).map(c => ({
            id: c.id,
            subject: c.subject,
            grade: c.grade ?? null,
            group_name: null,
            schedule_time: c.schedule_time || '',
            currency: c.currency || 'USD',
          }))
        }
        if (!isMissingSchemaError(res.error))
          return []
      }
    }
    return []
  }
  catch {
    return []
  }
}

async function fetchWeeklyScheduleSafe(supabase: SupabaseClient): Promise<ScheduleSlotDTO[]> {
  try {
    const { data, error } = await supabase
      .from('class_schedule')
      .select('id, weekday, start_time, end_time, room')
      .order('weekday', { ascending: true })
      .order('start_time', { ascending: true })

    if (error)
      return []
    return (data ?? []) as ScheduleSlotDTO[]
  }
  catch {
    return []
  }
}

async function fetchLibraryPulseSafe(supabase: SupabaseClient): Promise<{
  pulse: LibraryPulseDTO
  docCountByGrade: Map<string, number>
}> {
  const docCountByGrade = new Map<string, number>()
  try {
    let docsData: Array<Record<string, any>> = []
    const primaryDocs = await supabase
      .from('documents')
      .select('id, grade, is_public')

    if (!primaryDocs.error) {
      docsData = primaryDocs.data ?? []
    }
    else if (isMissingSchemaError(primaryDocs.error)) {
      for (const cols of ['id, grade', 'id']) {
        const res = await supabase.from('documents').select(cols)
        if (!res.error) {
          docsData = (res.data ?? []) as unknown as Array<Record<string, any>>
          break
        }
        if (!isMissingSchemaError(res.error))
          break
      }
    }

    let publicDocuments = 0
    for (const doc of docsData) {
      if (doc.is_public)
        publicDocuments++
      if (doc.grade) {
        docCountByGrade.set(doc.grade, (docCountByGrade.get(doc.grade) ?? 0) + 1)
      }
    }

    let totalFolders = 0
    try {
      const folderRes = await supabase
        .from('document_folders')
        .select('id', { count: 'exact', head: true })
      if (!folderRes.error) {
        totalFolders = folderRes.count ?? (Array.isArray(folderRes.data) ? folderRes.data.length : 0)
      }
    }
    catch {
      totalFolders = 0
    }

    return {
      pulse: {
        totalDocuments: docsData.length,
        publicDocuments,
        totalFolders,
      },
      docCountByGrade,
    }
  }
  catch {
    return {
      pulse: { totalDocuments: 0, publicDocuments: 0, totalFolders: 0 },
      docCountByGrade,
    }
  }
}

export async function getAdminSummary(supabase: SupabaseClient): Promise<AdminSummaryDTO> {
  const currentMonth = new Date().toISOString().slice(0, 7)
  const monthStartIso = `${currentMonth}-01T00:00:00.000Z`
  const last6Months = getLastNMonths(currentMonth, 6)
  const last6Periods = last6Months.map(m => `${m}-01`)

  const [
    monthPayments,
    pendingRes,
    pendingClassReqCount,
    announcementRes,
    allStudentsRes,
    classMap,
    historyPayRes,
    recentPayRes,
    activeClasses,
    weeklySchedule,
    libraryStats,
    settings,
  ] = await Promise.all([
    getPaymentsByMonth(supabase, currentMonth),
    supabase.from('app_users').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    countPendingClassRequests(supabase),
    supabase
      .from('announcements')
      .select('id, title, body, category, pinned, created_at')
      .eq('published', true)
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('students')
      .select('id, full_name, student_code, class_id, enrollment_date, active, created_at'),
    listClassSummariesMap(supabase),
    supabase
      .from('payments')
      .select('period, amount, paid_amount, status')
      .in('period', last6Periods),
    supabase
      .from('payments')
      .select('id, student_id, period, amount, paid_amount, currency, status, payment_method, reference_no, paid_at')
      .in('status', ['paid', 'partial', 'overdue'])
      .order('paid_at', { ascending: false })
      .limit(10),
    fetchActiveClassesSafe(supabase),
    fetchWeeklyScheduleSafe(supabase),
    fetchLibraryPulseSafe(supabase),
    getSchoolSettings(supabase),
  ])

  const studentRows = await fetchStudentsForSummary(supabase, allStudentsRes)

  const totalStudents = studentRows.length
  const activeStudentIdSet = new Set(
    studentRows.filter(s => s.active !== false).map(s => s.id as string),
  )
  let newRegistrationsThisMonth = 0
  const studentMap = new Map<string, { full_name: string, student_code: string | null, class_id: string | null }>()
  for (const s of studentRows) {
    studentMap.set(s.id, {
      full_name: s.full_name,
      student_code: s.student_code ?? null,
      class_id: s.class_id ?? null,
    })
    const regDate = String(s.enrollment_date || s.created_at || '')
    if (regDate.startsWith(currentMonth) || (s.created_at && String(s.created_at) >= monthStartIso)) {
      newRegistrationsThisMonth++
    }
  }

  let historyRows: Array<Record<string, any>> = []
  if (historyPayRes.error && isMissingSchemaError(historyPayRes.error)) {
    const fbHist = await supabase
      .from('payments')
      .select('period, amount, status')
      .in('period', last6Periods)
    historyRows = fbHist.data ?? []
  }
  else {
    historyRows = historyPayRes.data ?? []
  }

  const monthBuckets = new Map<string, { expected: number, collected: number }>()
  for (const m of last6Months) {
    monthBuckets.set(m, { expected: 0, collected: 0 })
  }
  for (const row of historyRows) {
    const m = String(row.period || '').slice(0, 7)
    const bucket = monthBuckets.get(m)
    if (!bucket)
      continue
    const amount = Number(row.amount) || 0
    const paid = row.paid_amount !== undefined && row.paid_amount !== null
      ? Number(row.paid_amount) || 0
      : row.status === 'paid'
        ? amount
        : 0
    bucket.expected += amount
    bucket.collected += paid
  }

  const revenueByMonth: MonthlyRevenuePointDTO[] = last6Months.map((m) => {
    if (m === currentMonth) {
      return {
        month: m,
        label: formatMonthShort(m),
        expected: monthPayments.monthlyTotalExpected,
        collected: monthPayments.monthlyTotalPaid,
      }
    }
    const bucket = monthBuckets.get(m) ?? { expected: 0, collected: 0 }
    return {
      month: m,
      label: formatMonthShort(m),
      expected: roundCurrency(bucket.expected),
      collected: roundCurrency(bucket.collected),
    }
  })

  let recentRows: Array<Record<string, any>> = []
  if (recentPayRes.error && isMissingSchemaError(recentPayRes.error)) {
    const fbRecent = await supabase
      .from('payments')
      .select('id, student_id, period, amount, currency, status, paid_at')
      .in('status', ['paid', 'partial'])
      .order('paid_at', { ascending: false })
      .limit(10)
    recentRows = fbRecent.data ?? []
  }
  else {
    recentRows = recentPayRes.data ?? []
  }

  const validRecentRows = recentRows.filter(r => r.paid_at && (Number(r.paid_amount ?? (r.status === 'paid' ? r.amount : 0)) > 0))
  const recentIds = validRecentRows.map(r => r.id).filter(Boolean) as string[]
  const [receiptsMap, summaryStudentClassMap] = await Promise.all([
    listLatestReceiptsByPaymentIds(supabase, recentIds),
    fetchStudentClassIdsMap(supabase, studentRows as Array<{ id: string, class_id?: string | null }>),
  ])

  const recentPayments: RecentPaymentActivityDTO[] = validRecentRows.slice(0, 8).map((r) => {
    const stu = studentMap.get(r.student_id)
    const stuClassIds = summaryStudentClassMap.get(r.student_id) ?? (stu?.class_id ? [stu.class_id] : [])
    const stuClasses = stuClassIds
      .map(cid => classMap.get(cid))
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
    const totalFee = Number(r.amount) || 0
    const paidAmount = r.paid_amount !== undefined && r.paid_amount !== null
      ? Number(r.paid_amount) || 0
      : r.status === 'paid'
        ? totalFee
        : 0
    const receipt = receiptsMap.get(r.id)
    return {
      paymentId: r.id,
      studentId: r.student_id,
      studentCode: stu?.student_code ?? null,
      fullName: stu?.full_name || 'Student',
      className: stuClasses.length > 0 ? stuClasses.map(formatClassDisplayName).join(', ') : null,
      period: String(r.period || '').slice(0, 7),
      amountPaid: roundCurrency(paidAmount),
      totalFee: roundCurrency(totalFee),
      currency: r.currency || 'USD',
      status: (r.status || 'paid') as PaymentStatus,
      paymentMethod: (r.payment_method || 'cash') as PaymentMethod,
      referenceNo: r.reference_no ?? null,
      paidAt: r.paid_at,
      receiptId: receipt?.id ?? null,
      receiptNumber: receipt?.receipt_number ?? null,
    }
  })

  const statusPriority: Record<string, number> = { overdue: 0, unpaid: 1, partial: 2 }
  const unpaidAlerts = monthPayments.items
    .filter(item => (item.status === 'unpaid' || item.status === 'partial' || item.status === 'overdue') && item.remaining > 0)
    .sort((a, b) => {
      const diff = (statusPriority[a.status] ?? 9) - (statusPriority[b.status] ?? 9)
      if (diff !== 0)
        return diff
      return b.remaining - a.remaining
    })
    .map(item => ({
      paymentId: item.paymentId,
      studentId: item.studentId,
      studentCode: item.studentCode,
      fullName: item.fullName,
      contact: item.contact,
      classId: item.classId,
      classIds: item.classIds,
      classInfo: item.classInfo,
      classes: item.classes,
      hasLinkedUser: item.hasLinkedUser,
      currency: item.currency,
      baseAmount: item.baseAmount,
      discountAmount: item.discountAmount,
      adjustmentAmount: item.adjustmentAmount,
      amount: item.amount,
      paidAmount: item.paidAmount,
      remaining: item.remaining,
      status: item.status,
      dueDate: item.dueDate,
      isOverdue: item.isOverdue,
      paymentMethod: item.paymentMethod,
      referenceNo: item.referenceNo,
      note: item.note,
    }))

  const pendingUserApprovals = pendingRes.count ?? 0
  const pendingClassRequests = pendingClassReqCount
  const unassignedStudentsCount = monthPayments.items.filter(
    item => activeStudentIdSet.has(item.studentId) && item.classIds.length === 0,
  ).length

  const collectionRate = monthPayments.monthlyTotalExpected > 0
    ? Math.min(100, Math.round((monthPayments.monthlyTotalPaid / monthPayments.monthlyTotalExpected) * 100))
    : (monthPayments.items.length > 0 && unpaidAlerts.length === 0 ? 100 : 0)

  const previousMonthCollected = revenueByMonth[revenueByMonth.length - 2]?.collected ?? 0
  const revenueGrowthPercent = previousMonthCollected > 0
    ? Number((((monthPayments.monthlyTotalPaid - previousMonthCollected) / previousMonthCollected) * 100).toFixed(1))
    : (monthPayments.monthlyTotalPaid > 0 ? 100 : null)

  const methodBuckets = new Map<PaymentMethod, { count: number, amount: number }>([
    ['khqr', { count: 0, amount: 0 }],
    ['cash', { count: 0, amount: 0 }],
    ['bank_transfer', { count: 0, amount: 0 }],
    ['card', { count: 0, amount: 0 }],
  ])
  for (const item of monthPayments.items) {
    if (item.paidAmount <= 0)
      continue
    const m: PaymentMethod = methodBuckets.has(item.paymentMethod) ? item.paymentMethod : 'cash'
    const bucket = methodBuckets.get(m)!
    bucket.count += 1
    bucket.amount += item.paidAmount
  }
  const paymentMethodBreakdown: PaymentMethodBreakdownDTO[] = [...methodBuckets.entries()]
    .map(([method, data]) => ({
      method,
      count: data.count,
      amount: roundCurrency(data.amount),
    }))
    .sort((a, b) => b.amount - a.amount)

  const classAggMap = new Map<string, {
    classId: string
    className: string
    subject: string
    grade: string | null
    groupName: string | null
    scheduleTime: string
    currency: string
    studentCount: number
    paidCount: number
    unpaidCount: number
    collected: number
    expected: number
  }>()

  for (const cls of activeClasses) {
    classAggMap.set(cls.id, {
      classId: cls.id,
      className: formatClassDisplayName(cls),
      subject: cls.subject,
      grade: cls.grade,
      groupName: cls.group_name,
      scheduleTime: cls.schedule_time,
      currency: cls.currency,
      studentCount: 0,
      paidCount: 0,
      unpaidCount: 0,
      collected: 0,
      expected: 0,
    })
  }

  const gradeAggMap = new Map<string, { studentCount: number, monthlyExpected: number }>()
  for (const item of monthPayments.items) {
    const itemClasses = item.classes
    if (itemClasses.length === 0) {
      const gBucket = gradeAggMap.get('Unassigned') ?? { studentCount: 0, monthlyExpected: 0 }
      gBucket.studentCount += 1
      gBucket.monthlyExpected += item.amount
      gradeAggMap.set('Unassigned', gBucket)
      continue
    }

    const totalClassPriceUsd = itemClasses.reduce(
      (sum, c) => sum + convertCurrencyAmount(Math.max(0, c.price), c.currency || 'USD', 'USD', settings.exchange_rate_khr),
      0,
    )
    const uniqueGradesSeen = new Set<string>()

    for (const info of itemClasses) {
      const infoPriceUsd = convertCurrencyAmount(Math.max(0, info.price), info.currency || 'USD', 'USD', settings.exchange_rate_khr)
      const weight = totalClassPriceUsd > 0 ? infoPriceUsd / totalClassPriceUsd : (1 / itemClasses.length)
      const gradeKey = info.grade || 'Unassigned'
      const gBucket = gradeAggMap.get(gradeKey) ?? { studentCount: 0, monthlyExpected: 0 }
      if (!uniqueGradesSeen.has(gradeKey)) {
        gBucket.studentCount += 1
        uniqueGradesSeen.add(gradeKey)
      }
      gBucket.monthlyExpected += item.amount * weight
      gradeAggMap.set(gradeKey, gBucket)

      let agg = classAggMap.get(info.id)
      if (!agg) {
        agg = {
          classId: info.id,
          className: formatClassDisplayName(info),
          subject: info.subject || 'Class',
          grade: info.grade ?? null,
          groupName: info.group_name ?? null,
          scheduleTime: info.schedule_time || '',
          currency: item.currency || info.currency || 'USD',
          studentCount: 0,
          paidCount: 0,
          unpaidCount: 0,
          collected: 0,
          expected: 0,
        }
        classAggMap.set(info.id, agg)
      }
      agg.studentCount += 1
      if (item.status === 'paid' || item.status === 'waived')
        agg.paidCount += 1
      if (item.remaining > 0)
        agg.unpaidCount += 1
      agg.collected += item.paidAmount * weight
      agg.expected += item.amount * weight
    }
  }

  const classPerformance: ClassPerformanceDTO[] = [...classAggMap.values()]
    .map(agg => ({
      ...agg,
      collected: roundCurrency(agg.collected),
      expected: roundCurrency(agg.expected),
      collectionRate: agg.expected > 0
        ? Math.min(100, Math.round((agg.collected / agg.expected) * 100))
        : (agg.studentCount > 0 && agg.unpaidCount === 0 ? 100 : 0),
    }))
    .sort((a, b) => b.expected - a.expected || b.studentCount - a.studentCount)

  const gradeDistribution: GradeDistributionDTO[] = CLASS_GRADES.map((g) => {
    const bucket = gradeAggMap.get(g.value)
    return {
      grade: g.value,
      studentCount: bucket?.studentCount ?? 0,
      documentCount: libraryStats.docCountByGrade.get(g.value) ?? 0,
      monthlyExpected: roundCurrency(bucket?.monthlyExpected ?? 0),
    }
  })
  const unassignedGradeBucket = gradeAggMap.get('Unassigned')
  if (unassignedGradeBucket && unassignedGradeBucket.studentCount > 0) {
    gradeDistribution.push({
      grade: 'Unassigned',
      studentCount: unassignedGradeBucket.studentCount,
      documentCount: 0,
      monthlyExpected: roundCurrency(unassignedGradeBucket.monthlyExpected),
    })
  }

  return {
    currentMonth,
    totalStudents,
    totalActiveStudents: activeStudentIdSet.size,
    newRegistrationsThisMonth,
    monthlyTotalExpected: monthPayments.monthlyTotalExpected,
    monthlyTotalPaid: monthPayments.monthlyTotalPaid,
    monthlyTotalRemaining: monthPayments.monthlyTotalRemaining,
    paidCount: monthPayments.paidCount,
    partialCount: monthPayments.partialCount,
    unpaidCount: monthPayments.unpaidCount,
    overdueCount: monthPayments.overdueCount,
    waivedCount: monthPayments.waivedCount,
    alertCount: unpaidAlerts.length,
    unpaidAlerts,
    pendingApprovals: pendingUserApprovals + pendingClassRequests,
    pendingUserApprovals,
    pendingClassRequests,
    unassignedStudentsCount,
    collectionRate,
    previousMonthCollected: roundCurrency(previousMonthCollected),
    revenueGrowthPercent,
    paymentMethodBreakdown,
    classPerformance,
    gradeDistribution,
    weeklySchedule,
    libraryPulse: libraryStats.pulse,
    revenueByMonth,
    recentPayments,
    latestAnnouncement: announcementRes.data ?? null,
  }
}
