<script setup lang="ts">
import type { ClassDTO, PaymentItemDTO, PaymentsMonthDTO, PaymentStatus, ReceiptDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'
import { downloadPaymentsMonthXlsx } from '~/utils/exportExcel'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const router = useRouter()
const { t, locale, displayCurrency } = useLocale()
const { exchangeRateKhr } = useSchoolSettings()
const { formatMoney, formatClassLabel, formatPaymentMethod } = useFormatters()

const defaultMonth = new Date().toISOString().slice(0, 7)
const rawMonthQuery = typeof route.query.month === 'string' && /^\d{4}-\d{2}$/.test(route.query.month) ? route.query.month : defaultMonth
const selectedMonth = ref(rawMonthQuery)
const activeTab = ref<'all' | 'alerts'>(route.query.tab === 'alerts' ? 'alerts' : 'all')
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
type PaymentStatusFilter = 'all' | 'outstanding' | PaymentStatus
const VALID_PAYMENT_STATUSES = new Set<string>(['all', 'outstanding', 'paid', 'partial', 'unpaid', 'overdue', 'waived'])
const rawStatusQuery = typeof route.query.status === 'string' ? route.query.status : 'all'
const statusFilter = ref<PaymentStatusFilter>(
  (VALID_PAYMENT_STATUSES.has(rawStatusQuery) ? rawStatusQuery : 'all') as PaymentStatusFilter,
)
const classFilter = ref<string>(typeof route.query.classId === 'string' && route.query.classId ? route.query.classId : 'all')
const statusOptions = computed<ReadonlyArray<{ value: PaymentStatusFilter, label: string }>>(() => [
  { value: 'all', label: t('common.all') },
  { value: 'outstanding', label: locale.value === 'km' ? 'មិនទាន់បង់ / ជំពាក់' : 'Outstanding' },
  { value: 'paid', label: t('status.paid') },
  { value: 'partial', label: t('status.partial') },
  { value: 'unpaid', label: t('status.unpaid') },
  { value: 'overdue', label: t('status.overdue') },
  { value: 'waived', label: t('status.waived') },
])

watch(() => [route.query.tab, route.query.classId, route.query.status, route.query.month, route.query.search], ([tab, cid, st, mo, sq]) => {
  activeTab.value = tab === 'alerts' ? 'alerts' : 'all'
  classFilter.value = typeof cid === 'string' && cid ? cid : 'all'
  statusFilter.value = (typeof st === 'string' && VALID_PAYMENT_STATUSES.has(st) ? st : 'all') as PaymentStatusFilter
  selectedMonth.value = typeof mo === 'string' && /^\d{4}-\d{2}$/.test(mo) ? mo : defaultMonth
  search.value = typeof sq === 'string' ? sq : ''
})

watch([activeTab, classFilter, statusFilter, selectedMonth, search], ([tab, cid, st, mo, sq]) => {
  const nextQuery: Record<string, any> = { ...route.query }
  if (tab === 'alerts')
    nextQuery.tab = 'alerts'
  else
    delete nextQuery.tab
  if (cid && cid !== 'all')
    nextQuery.classId = cid
  else
    delete nextQuery.classId
  if (st && st !== 'all')
    nextQuery.status = st
  else
    delete nextQuery.status
  if (mo && mo !== defaultMonth)
    nextQuery.month = mo
  else
    delete nextQuery.month
  if (sq && sq.trim())
    nextQuery.search = sq.trim()
  else
    delete nextQuery.search
  router.replace({ query: nextQuery })
})

const { data, pending, error, refresh } = useInstantFetch<PaymentsMonthDTO>('/api/payments', {
  key: computed(() => `payments-${selectedMonth.value}`),
  query: computed(() => ({ month: selectedMonth.value })),
  watch: [selectedMonth],
})
const { data: classes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['payments', 'students', 'classes', 'settings'], () => {
  void refresh()
  void refreshClasses()
})

const editingItem = ref<PaymentItemDTO | null>(null)
const busyStudentId = ref<string | null>(null)
const generatingInvoices = ref(false)
const recentlyUpdatedId = ref<string | null>(null)
let flashTimer: ReturnType<typeof setTimeout> | undefined

const viewingReceiptId = ref<string | null>(null)
const preloadedReceipt = ref<ReceiptDTO | null>(null)

const assigningClassItem = ref<PaymentItemDTO | null>(null)
const selectedAssignClassIds = ref<string[]>([])
const assigningClass = ref(false)

const clearingItem = ref<PaymentItemDTO | null>(null)
const clearing = ref(false)

const removingItem = ref<PaymentItemDTO | null>(null)
const removeMode = ref<'deactivate' | 'delete'>('deactivate')
const removeAlsoUser = ref(true)
const removing = ref(false)

function triggerRowFlash(studentId: string) {
  recentlyUpdatedId.value = studentId
  if (flashTimer)
    clearTimeout(flashTimer)
  flashTimer = setTimeout(() => {
    if (recentlyUpdatedId.value === studentId)
      recentlyUpdatedId.value = null
  }, 750)
}

onBeforeUnmount(() => {
  if (flashTimer)
    clearTimeout(flashTimer)
})

const filteredItems = computed(() => {
  const list = data.value?.items ?? []
  const q = search.value.trim().toLowerCase()
  return list.filter((item) => {
    if (statusFilter.value === 'outstanding') {
      if (item.remaining <= 0)
        return false
    }
    else if (statusFilter.value !== 'all' && item.status !== statusFilter.value) {
      return false
    }
    if (classFilter.value === 'none' && item.classIds.length > 0)
      return false
    if (classFilter.value !== 'all' && classFilter.value !== 'none' && !item.classIds.includes(classFilter.value))
      return false
    if (
      q
      && !item.fullName.toLowerCase().includes(q)
      && !(item.studentCode || '').toLowerCase().includes(q)
      && !(item.note || '').toLowerCase().includes(q)
      && !item.classes.some(c =>
        c.subject.toLowerCase().includes(q)
        || (c.grade || '').toLowerCase().includes(q)
        || (c.group_name || '').toLowerCase().includes(q),
      )
    ) {
      return false
    }
    return true
  })
})

const alertItems = computed(() => {
  const priority: Record<string, number> = { overdue: 0, unpaid: 1, partial: 2 }
  return (data.value?.items ?? [])
    .filter(item => (item.status === 'unpaid' || item.status === 'partial' || item.status === 'overdue') && item.remaining > 0)
    .sort((a, b) => {
      const diff = (priority[a.status] ?? 9) - (priority[b.status] ?? 9)
      if (diff !== 0)
        return diff
      return b.remaining - a.remaining
    })
})

const availableAssignClasses = computed(() => {
  const enrolledSet = new Set(assigningClassItem.value?.classIds ?? [])
  return (classes.value ?? []).filter(c => c.active || enrolledSet.has(c.id))
})

function toggleAssignClassSelection(id: string) {
  if (selectedAssignClassIds.value.includes(id)) {
    selectedAssignClassIds.value = selectedAssignClassIds.value.filter(cid => cid !== id)
  }
  else {
    selectedAssignClassIds.value = [...selectedAssignClassIds.value, id]
  }
}

function statusBadgeVariant(status: PaymentStatus): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'paid')
    return 'default'
  if (status === 'waived')
    return 'outline'
  if (status === 'partial')
    return 'secondary'
  return 'destructive'
}

function recomputeMonthSummary(monthData: PaymentsMonthDTO): PaymentsMonthDTO {
  let monthlyTotalExpected = 0
  let monthlyTotalPaid = 0
  let monthlyTotalRemaining = 0
  let paidCount = 0
  let partialCount = 0
  let unpaidCount = 0
  let overdueCount = 0
  let waivedCount = 0

  for (const row of monthData.items) {
    monthlyTotalExpected += row.amount
    monthlyTotalPaid += row.paidAmount
    monthlyTotalRemaining += row.remaining
    if (row.status === 'paid')
      paidCount++
    else if (row.status === 'waived')
      waivedCount++
    else if (row.status === 'overdue')
      overdueCount++
    else if (row.status === 'partial')
      partialCount++
    else
      unpaidCount++
  }

  return {
    ...monthData,
    monthlyTotalExpected: Number(monthlyTotalExpected.toFixed(2)),
    monthlyTotalPaid: Number(monthlyTotalPaid.toFixed(2)),
    monthlyTotalRemaining: Number(monthlyTotalRemaining.toFixed(2)),
    paidCount,
    partialCount,
    unpaidCount,
    overdueCount,
    waivedCount,
  }
}

function applyOptimisticItem(studentId: string, updater: (item: PaymentItemDTO) => PaymentItemDTO) {
  if (!data.value)
    return
  const nextItems = data.value.items.map(row => (row.studentId === studentId ? updater(row) : row))
  data.value = recomputeMonthSummary({
    ...data.value,
    items: nextItems,
  })
}

function exportMonthExcel() {
  if (!data.value)
    return
  downloadPaymentsMonthXlsx(data.value, {
    displayCurrency: displayCurrency.value,
    exchangeRateKhr: exchangeRateKhr.value,
  })
  toast.success('Payments Excel (.xlsx) downloaded')
}

function openReceiptModal(id: string | null, preloaded?: ReceiptDTO | null) {
  if (!id && !preloaded)
    return
  preloadedReceipt.value = preloaded ?? null
  viewingReceiptId.value = id ?? preloaded?.id ?? null
}

async function generateInvoices() {
  markLocalMutation()
  generatingInvoices.value = true
  try {
    const res = await $fetch<{ createdCount: number, skippedCount: number }>('/api/payments/generate', {
      method: 'POST',
      body: { month: selectedMonth.value },
    })
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache(`payments-${selectedMonth.value}`)
    notifyLiveChange(['payments'])
    toast.success(`Generated ${res.createdCount} invoice(s) (${res.skippedCount} skipped)`)
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to generate invoices')
  }
  finally {
    generatingInvoices.value = false
  }
}

async function markFullPaid(item: PaymentItemDTO) {
  if (item.amount <= 0 && !item.isFreeTuition) {
    editingItem.value = item
    toast.info('Set a tuition fee or assign a class first')
    return
  }

  markLocalMutation()
  const snapshot = data.value ? { ...data.value, items: data.value.items.map(i => ({ ...i })) } : null
  applyOptimisticItem(item.studentId, row => ({
    ...row,
    paidAmount: row.amount,
    remaining: 0,
    status: 'paid',
  }))
  triggerRowFlash(item.studentId)
  busyStudentId.value = item.studentId

  try {
    const saved = await $fetch<{ id?: string, paid_at?: string | null, receipt?: ReceiptDTO | null }>('/api/payments', {
      method: 'POST',
      body: {
        studentId: item.studentId,
        month: selectedMonth.value,
        baseAmount: item.baseAmount,
        discountAmount: item.discountAmount,
        adjustmentAmount: item.adjustmentAmount,
        amount: item.amount,
        paidAmount: item.amount,
        currency: item.currency || 'USD',
        paymentMethod: item.paymentMethod || 'cash',
        dueDate: item.dueDate,
        status: 'paid',
        note: item.note || null,
      },
    })
    if (saved?.id) {
      applyOptimisticItem(item.studentId, row => ({
        ...row,
        paymentId: saved.id ?? row.paymentId,
        paidAt: saved.paid_at ?? row.paidAt,
        latestReceiptId: saved.receipt?.id ?? row.latestReceiptId,
        latestReceiptNumber: saved.receipt?.receipt_number ?? row.latestReceiptNumber,
      }))
    }
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache(`student-${item.studentId}`)
    notifyLiveChange(['payments'])
    if (saved?.receipt) {
      toast.success(`${item.fullName} marked paid · Receipt ${saved.receipt.receipt_number}`, {
        action: {
          label: t('dashboard.viewReceipt'),
          onClick: () => openReceiptModal(saved.receipt!.id, saved.receipt!),
        },
      })
    }
    else {
      toast.success(`${item.fullName} marked as fully paid`)
    }
  }
  catch (err: any) {
    if (snapshot)
      data.value = snapshot
    toast.error(err?.data?.message || 'Failed to update payment')
  }
  finally {
    busyStudentId.value = null
  }
}

async function markUnpaid(item: PaymentItemDTO) {
  markLocalMutation()
  const snapshot = data.value ? { ...data.value, items: data.value.items.map(i => ({ ...i })) } : null
  applyOptimisticItem(item.studentId, row => ({
    ...row,
    paidAmount: 0,
    remaining: row.amount,
    status: 'unpaid',
    paidAt: null,
  }))
  triggerRowFlash(item.studentId)
  busyStudentId.value = item.studentId

  try {
    const saved = await $fetch<{ id?: string, status?: PaymentStatus }>('/api/payments', {
      method: 'POST',
      body: {
        studentId: item.studentId,
        month: selectedMonth.value,
        amount: item.amount,
        paidAmount: 0,
        currency: item.currency || 'USD',
        status: 'unpaid',
        note: item.note || null,
      },
    })
    if (saved?.id || saved?.status) {
      applyOptimisticItem(item.studentId, row => ({
        ...row,
        paymentId: saved.id ?? row.paymentId,
        status: saved.status ?? row.status,
      }))
    }
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache(`student-${item.studentId}`)
    notifyLiveChange(['payments'])
    toast.success(`${item.fullName} reset to unpaid`)
  }
  catch (err: any) {
    if (snapshot)
      data.value = snapshot
    toast.error(err?.data?.message || 'Failed to update payment')
  }
  finally {
    busyStudentId.value = null
  }
}

function requestClearPayment(item: PaymentItemDTO) {
  if (!item.paymentId)
    return
  clearingItem.value = item
}

async function confirmClearPayment() {
  const item = clearingItem.value
  if (!item?.paymentId)
    return
  clearing.value = true
  try {
    await deletePayment(item)
    clearingItem.value = null
  }
  finally {
    clearing.value = false
  }
}

async function deletePayment(item: PaymentItemDTO) {
  if (!item.paymentId)
    return
  markLocalMutation()
  const snapshot = data.value ? { ...data.value, items: data.value.items.map(i => ({ ...i })) } : null
  applyOptimisticItem(item.studentId, row => ({
    ...row,
    paymentId: null,
    paidAmount: 0,
    remaining: row.amount,
    status: 'unpaid',
    paidAt: null,
    note: '',
    latestReceiptId: null,
    latestReceiptNumber: null,
  }))
  triggerRowFlash(item.studentId)
  busyStudentId.value = item.studentId

  try {
    const forceFlag = item.referenceNo || item.paymentMethod === 'khqr' ? '?force=1' : ''
    await $fetch(`/api/payments/${item.paymentId}${forceFlag}`, { method: 'DELETE' })
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache(`student-${item.studentId}`)
    notifyLiveChange(['payments'])
    await refresh()
    toast.success('Payment record removed')
  }
  catch (err: any) {
    if (snapshot)
      data.value = snapshot
    toast.error(err?.data?.message || 'Failed to delete payment')
  }
  finally {
    busyStudentId.value = null
  }
}

async function handleDialogSaved(receipt?: ReceiptDTO | null) {
  const savedStudentId = editingItem.value?.studentId
  invalidateFetchCache('admin-summary')
  invalidateFetchCache('admin-reports-')
  if (savedStudentId)
    invalidateFetchCache(`student-${savedStudentId}`)
  notifyLiveChange(['payments'])
  await refresh()
  if (savedStudentId)
    triggerRowFlash(savedStudentId)
  if (receipt) {
    openReceiptModal(receipt.id, receipt)
  }
}

function openAssignClass(item: PaymentItemDTO) {
  assigningClassItem.value = item
  selectedAssignClassIds.value = [...(item.classIds ?? (item.classId ? [item.classId] : []))]
}

async function saveAssignClass() {
  const item = assigningClassItem.value
  if (!item)
    return
  markLocalMutation()
  assigningClass.value = true
  try {
    await $fetch(`/api/students/${item.studentId}`, {
      method: 'PATCH',
      body: { class_ids: selectedAssignClassIds.value },
    })
    assigningClassItem.value = null
    invalidateFetchCache('admin-students')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache(`student-${item.studentId}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students', 'payments', 'classes'])
    toast.success(`Updated class for ${item.fullName}`)
    await refresh()
    triggerRowFlash(item.studentId)
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update class')
  }
  finally {
    assigningClass.value = false
  }
}

function requestRemoveStudent(item: PaymentItemDTO) {
  removingItem.value = item
  removeMode.value = 'deactivate'
  removeAlsoUser.value = item.hasLinkedUser
}

async function confirmRemoveStudent() {
  const item = removingItem.value
  if (!item)
    return

  markLocalMutation()
  const snapshot = data.value ? { ...data.value, items: data.value.items.map(i => ({ ...i })) } : null
  if (data.value) {
    data.value = recomputeMonthSummary({
      ...data.value,
      items: data.value.items.filter(row => row.studentId !== item.studentId),
    })
  }

  removing.value = true
  busyStudentId.value = item.studentId
  try {
    if (removeMode.value === 'deactivate') {
      await $fetch(`/api/students/${item.studentId}`, {
        method: 'PATCH',
        body: { active: false },
      })
      toast.success(`${item.fullName} removed from active payments`)
    }
    else {
      const includeUser = item.hasLinkedUser && removeAlsoUser.value
      await $fetch(`/api/students/${item.studentId}${includeUser ? '?deleteUser=1' : ''}`, {
        method: 'DELETE',
      })
      toast.success(`Deleted ${item.fullName} permanently`)
    }

    removingItem.value = null
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-reports-')
    invalidateFetchCache('admin-classes')
    invalidateFetchCache('admin-students')
    invalidateFetchCache(`student-${item.studentId}`)
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students', 'payments', 'approvals', 'classes'])
  }
  catch (err: any) {
    if (snapshot)
      data.value = snapshot
    toast.error(err?.data?.message || 'Failed to remove student')
  }
  finally {
    removing.value = false
    busyStudentId.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <MotionPageHeader
      :title="t('payments.title')"
      :description="t('payments.description')"
    >
      <template #actions>
        <Input v-model="selectedMonth" type="month" class="w-40" />
        <Button
          type="button"
          variant="outline"
          class="pressable"
          :disabled="!data"
          @click="exportMonthExcel"
        >
          <Icon name="i-lucide-file-spreadsheet" class="mr-2 size-4" />
          {{ t('reports.exportExcel') }}
        </Button>
        <Button
          type="button"
          class="pressable"
          :disabled="generatingInvoices"
          @click="generateInvoices"
        >
          <Icon name="i-lucide-file-plus-2" class="mr-2 size-4" />
          {{ generatingInvoices ? t('payments.generating') : t('payments.generateInvoices') }}
        </Button>
      </template>
    </MotionPageHeader>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load payments</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <div class="grid gap-4 sm:grid-cols-3">
      <MotionStatCard
        :title="`${t('dashboard.collected')} (${selectedMonth})`"
        icon="i-lucide-wallet"
        :delay="40"
        :progress-value="data?.monthlyTotalPaid ?? 0"
        :progress-max="data?.monthlyTotalExpected ?? 0"
      >
        <template #value>
          <span class="tabular-nums">{{ formatMoney(data?.monthlyTotalPaid ?? 0, 'USD') }}</span>
        </template>
        <template #subtitle>
          {{ t('dashboard.ofExpected', { amount: formatMoney(data?.monthlyTotalExpected ?? 0, 'USD') }) }}
        </template>
      </MotionStatCard>

      <MotionStatCard
        :title="t('payments.remainingBalance')"
        icon="i-lucide-coins"
        :delay="90"
      >
        <template #value>
          <span class="tabular-nums">{{ formatMoney(data?.monthlyTotalRemaining ?? 0, 'USD') }}</span>
        </template>
        <template #subtitle>
          {{ data?.paidCount ?? 0 }} {{ t('status.paid') }} ·
          {{ data?.partialCount ?? 0 }} {{ t('status.partial') }} ·
          {{ (data?.unpaidCount ?? 0) + (data?.overdueCount ?? 0) }} {{ t('status.unpaid') }}
        </template>
      </MotionStatCard>

      <MotionStatCard
        :title="t('dashboard.unpaidAlerts')"
        :value="alertItems.length"
        icon="i-lucide-bell-ring"
        icon-class="text-amber-500"
        :delay="140"
      >
        <template #subtitle>
          {{ data?.overdueCount ?? 0 }} {{ t('status.overdue') }} · {{ data?.waivedCount ?? 0 }} {{ t('status.waived') }}
        </template>
      </MotionStatCard>
    </div>

    <MotionReveal :delay="160">
      <Tabs v-model="activeTab" class="space-y-4">
        <TabsList>
          <TabsTrigger value="all" class="motion-pill pressable">
            {{ t('common.all') }}
          </TabsTrigger>
          <TabsTrigger value="alerts" class="motion-pill pressable gap-2">
            <span>{{ t('dashboard.unpaidAlerts') }}</span>
            <Transition name="fade-swap">
              <Badge v-if="alertItems.length > 0" variant="destructive" class="h-5 px-1.5 text-xs tabular-nums">
                <MotionAnimatedNumber :value="alertItems.length" />
              </Badge>
            </Transition>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="all" class="space-y-4">
          <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                v-model="search"
                placeholder="Search student, ID, class, or note..."
                class="sm:w-60"
              />
              <Select v-if="(classes?.length ?? 0) > 0" v-model="classFilter">
                <SelectTrigger class="sm:w-48">
                  <SelectValue :placeholder="t('common.allClasses')" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {{ t('common.allClasses') }}
                  </SelectItem>
                  <SelectItem v-for="cls in classes" :key="cls.id" :value="cls.id">
                    {{ formatClassLabel(cls) }}
                  </SelectItem>
                  <SelectItem value="none">
                    {{ t('common.noClass') }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <MotionFilterPills v-model="statusFilter" :options="statusOptions" />
          </div>

          <!-- Mobile cards -->
          <Transition name="fade-swap" mode="out-in">
            <MotionCardSkeleton
              v-if="pending && !data"
              :key="`all-mobile-loading-${selectedMonth}`"
              :count="3"
              class="md:hidden"
            />

            <TransitionGroup
              v-else
              :key="`all-mobile-list-${selectedMonth}`"
              name="list"
              tag="div"
              class="flex flex-col gap-3 md:hidden"
            >
              <PaymentsPaymentCardMobile
                v-for="item in filteredItems"
                :key="item.studentId"
                :item="item"
                mode="all"
                :busy="busyStudentId === item.studentId"
                :highlighted="recentlyUpdatedId === item.studentId"
                @pay-full="markFullPaid"
                @partial-pay="editingItem = $event"
                @mark-unpaid="markUnpaid"
                @delete="requestClearPayment"
                @remove="requestRemoveStudent"
                @edit-class="openAssignClass"
                @view-receipt="id => openReceiptModal(id)"
              />

              <MotionEmptyState
                v-if="filteredItems.length === 0"
                key="empty-all-mobile"
                illustration="empty-students"
                size="md"
                card
                :description="search || statusFilter !== 'all' || classFilter !== 'all' ? 'No students match your filter.' : 'No active students found.'"
              />
            </TransitionGroup>
          </Transition>

          <!-- Desktop table -->
          <Card class="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{{ t('students.fullName') }}</TableHead>
                  <TableHead>{{ t('nav.classes') }}</TableHead>
                  <TableHead>Paid / Fee</TableHead>
                  <TableHead>{{ t('payments.remaining') }}</TableHead>
                  <TableHead>{{ t('common.status') }}</TableHead>
                  <TableHead class="text-right">
                    {{ t('common.actions') }}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <Transition name="fade-swap" mode="out-in">
                <MotionTableSkeleton
                  v-if="pending && !data"
                  :key="`all-table-loading-${selectedMonth}`"
                  :columns="6"
                  :rows="4"
                />
                <TransitionGroup
                  v-else
                  :key="`all-table-body-${selectedMonth}`"
                  tag="tbody"
                  name="list"
                  data-slot="table-body"
                  class="[&_tr:last-child]:border-0"
                >
                  <TableRow
                    v-for="item in filteredItems"
                    :key="item.studentId"
                    class="motion-row"
                    :class="recentlyUpdatedId === item.studentId ? 'row-updated' : ''"
                  >
                    <TableCell class="font-medium">
                      <NuxtLink :to="`/admin/students/${item.studentId}`" class="hover:underline">
                        {{ item.fullName }}
                      </NuxtLink>
                      <p v-if="item.studentCode" class="font-mono text-[11px] text-muted-foreground">
                        {{ item.studentCode }}
                      </p>
                      <p v-if="item.note" class="max-w-[220px] truncate text-[11px] text-muted-foreground">
                        {{ item.note }}
                      </p>
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        class="motion-pill pressable inline-flex flex-wrap items-center gap-1 rounded-md border px-2 py-0.5 text-left text-xs transition-colors hover:bg-muted"
                        :class="item.classes.length > 0 ? 'border-border text-foreground' : 'border-dashed border-muted-foreground/40 text-muted-foreground'"
                        @click="openAssignClass(item)"
                      >
                        <span v-if="item.classes.length > 0">
                          {{ item.classes.map(c => formatClassLabel(c)).join(' + ') }}
                        </span>
                        <span v-else>Set class</span>
                      </button>
                    </TableCell>
                    <TableCell class="min-w-[140px] space-y-1.5 tabular-nums">
                      <div class="text-xs">
                        <span class="font-semibold text-foreground">{{ formatMoney(item.paidAmount, item.currency) }}</span>
                        <span class="text-muted-foreground"> / {{ formatMoney(item.amount, item.currency) }}</span>
                      </div>
                      <MotionProgressBar
                        :value="item.paidAmount"
                        :max="item.amount"
                        :tone="item.status === 'paid' || item.status === 'waived' ? 'emerald' : item.status === 'partial' ? 'amber' : 'destructive'"
                      />
                    </TableCell>
                    <TableCell class="font-semibold tabular-nums" :class="item.remaining > 0 ? 'text-destructive' : 'text-muted-foreground'">
                      {{ formatMoney(item.remaining, item.currency) }}
                    </TableCell>
                    <TableCell>
                      <div class="space-y-1">
                        <Badge :variant="statusBadgeVariant(item.status)" class="capitalize">
                          {{ t(`status.${item.status}` as any) }}
                        </Badge>
                        <p v-if="item.paidAmount > 0" class="text-[11px] text-muted-foreground">
                          {{ formatPaymentMethod(item.paymentMethod) }}
                          <span v-if="item.referenceNo" class="font-mono text-foreground/80"> · {{ item.referenceNo }}</span>
                        </p>
                        <p v-else-if="item.dueDate" class="text-[11px] text-muted-foreground tabular-nums">
                          {{ t('payments.dueDate') }}: {{ item.dueDate }}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell class="text-right">
                      <div class="flex items-center justify-end gap-1.5">
                        <Button
                          v-if="item.status !== 'paid' && item.status !== 'waived'"
                          size="sm"
                          class="pressable"
                          :disabled="busyStudentId === item.studentId"
                          @click="markFullPaid(item)"
                        >
                          {{ t('payments.payFull') }}
                        </Button>
                        <Button
                          v-else-if="item.latestReceiptId"
                          size="sm"
                          variant="outline"
                          class="pressable"
                          @click="openReceiptModal(item.latestReceiptId)"
                        >
                          <Icon name="i-lucide-receipt" class="mr-1.5 size-3.5" />
                          {{ t('dashboard.viewReceipt') }}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          class="pressable"
                          :disabled="busyStudentId === item.studentId"
                          @click="editingItem = item"
                        >
                          {{ item.status === 'paid' ? t('common.edit') : t('payments.partialPay') }}
                        </Button>
                        <Button
                          v-if="item.latestReceiptId && item.status !== 'paid' && item.status !== 'waived'"
                          type="button"
                          size="icon"
                          variant="ghost"
                          class="pressable size-8 text-muted-foreground"
                          :title="t('dashboard.viewReceipt')"
                          @click="openReceiptModal(item.latestReceiptId)"
                        >
                          <Icon name="i-lucide-receipt" class="size-3.5" />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger as-child>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              class="pressable size-8 text-muted-foreground"
                              :disabled="busyStudentId === item.studentId"
                              aria-label="More actions"
                            >
                              <Icon name="i-lucide-more-horizontal" class="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem @click="editingItem = item">
                              <Icon name="i-lucide-pencil" class="mr-2 size-4" />
                              {{ t('payments.partialPay') }}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              v-if="item.latestReceiptId"
                              @click="openReceiptModal(item.latestReceiptId)"
                            >
                              <Icon name="i-lucide-receipt" class="mr-2 size-4" />
                              {{ t('dashboard.viewReceipt') }}
                            </DropdownMenuItem>
                            <DropdownMenuItem @click="openAssignClass(item)">
                              <Icon name="i-lucide-book-open" class="mr-2 size-4" />
                              Assign Class
                            </DropdownMenuItem>
                            <DropdownMenuItem @click="navigateTo(`/admin/students/${item.studentId}`)">
                              <Icon name="i-lucide-user" class="mr-2 size-4" />
                              Student Profile
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              v-if="item.status !== 'unpaid' && item.status !== 'waived'"
                              @click="markUnpaid(item)"
                            >
                              <Icon name="i-lucide-rotate-ccw" class="mr-2 size-4" />
                              {{ t('payments.markUnpaid') }}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              v-if="item.paymentId"
                              @click="requestClearPayment(item)"
                            >
                              <Icon name="i-lucide-eraser" class="mr-2 size-4" />
                              Clear Payment
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              class="text-destructive focus:text-destructive"
                              @click="requestRemoveStudent(item)"
                            >
                              <Icon name="i-lucide-trash-2" class="mr-2 size-4" />
                              Remove Student
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                  <TableRow v-if="filteredItems.length === 0" key="empty-all-desktop">
                    <TableCell colspan="6" class="py-10 text-center text-muted-foreground">
                      {{ search || statusFilter !== 'all' || classFilter !== 'all' ? 'No students match your filter.' : 'No active students found.' }}
                    </TableCell>
                  </TableRow>
                </TransitionGroup>
              </Transition>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="alerts" class="space-y-4">
          <Transition name="fade-swap" mode="out-in">
            <div
              v-if="(!pending || Boolean(data)) && alertItems.length > 0"
              :key="`alerts-banner-${selectedMonth}`"
              role="status"
              class="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
            >
              <MotionStateIllustration name="alert" size="sm" class="mt-0.5 text-destructive" />
              <div class="min-w-0 space-y-0.5">
                <p class="font-medium text-destructive">
                  <MotionAnimatedNumber :value="alertItems.length" /> student(s) haven't paid in full for {{ selectedMonth }}
                </p>
                <p class="text-destructive/90">
                  Total remaining balance to collect: <strong class="font-semibold">{{ formatMoney(data?.monthlyTotalRemaining ?? 0, 'USD') }}</strong>.
                </p>
              </div>
            </div>
          </Transition>

          <Transition name="fade-swap" mode="out-in">
            <MotionEmptyState
              v-if="(!pending || Boolean(data)) && alertItems.length === 0"
              :key="`alerts-clear-${selectedMonth}`"
              illustration="all-paid"
              card
              :title="t('dashboard.allPaidTitle', { month: selectedMonth })"
              :description="t('dashboard.allPaidDesc')"
            />

            <div v-else :key="`alerts-list-${selectedMonth}`" class="space-y-4">
              <Transition name="fade-swap" mode="out-in">
                <MotionCardSkeleton
                  v-if="pending && !data"
                  :key="`alerts-mobile-loading-${selectedMonth}`"
                  :count="3"
                  class="md:hidden"
                />

                <TransitionGroup
                  v-else
                  :key="`alerts-mobile-list-${selectedMonth}`"
                  name="list"
                  tag="div"
                  class="flex flex-col gap-3 md:hidden"
                >
                  <PaymentsPaymentCardMobile
                    v-for="item in alertItems"
                    :key="item.studentId"
                    :item="item"
                    mode="alerts"
                    :busy="busyStudentId === item.studentId"
                    :highlighted="recentlyUpdatedId === item.studentId"
                    @pay-full="markFullPaid"
                    @partial-pay="editingItem = $event"
                    @remove="requestRemoveStudent"
                    @edit-class="openAssignClass"
                    @view-receipt="id => openReceiptModal(id)"
                  />
                </TransitionGroup>
              </Transition>

              <Card class="hidden overflow-hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{{ t('students.fullName') }}</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>Paid / Fee</TableHead>
                      <TableHead>{{ t('payments.remaining') }}</TableHead>
                      <TableHead>{{ t('common.status') }}</TableHead>
                      <TableHead>{{ t('payments.dueDate') }}</TableHead>
                      <TableHead class="text-right">
                        {{ t('common.actions') }}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <Transition name="fade-swap" mode="out-in">
                    <MotionTableSkeleton
                      v-if="pending && !data"
                      :key="`alerts-table-loading-${selectedMonth}`"
                      :columns="7"
                      :rows="4"
                    />
                    <TransitionGroup
                      v-else
                      :key="`alerts-table-body-${selectedMonth}`"
                      tag="tbody"
                      name="list"
                      data-slot="table-body"
                      class="[&_tr:last-child]:border-0"
                    >
                      <TableRow
                        v-for="item in alertItems"
                        :key="item.studentId"
                        class="motion-row"
                        :class="recentlyUpdatedId === item.studentId ? 'row-updated' : ''"
                      >
                        <TableCell class="font-medium">
                          <div>{{ item.fullName }}</div>
                          <div v-if="item.classes.length > 0" class="mt-1 flex flex-wrap gap-1">
                            <Badge
                              v-for="cls in item.classes"
                              :key="cls.id"
                              variant="outline"
                              class="text-[11px] font-normal"
                            >
                              {{ formatClassLabel(cls) }}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell class="text-muted-foreground">
                          {{ item.contact || '—' }}
                        </TableCell>
                        <TableCell class="tabular-nums">
                          {{ formatMoney(item.paidAmount, item.currency) }} / {{ formatMoney(item.amount, item.currency) }}
                        </TableCell>
                        <TableCell class="font-semibold text-destructive tabular-nums">
                          {{ formatMoney(item.remaining, item.currency) }}
                        </TableCell>
                        <TableCell>
                          <Badge :variant="statusBadgeVariant(item.status)" class="capitalize">
                            {{ t(`status.${item.status}` as any) }}
                          </Badge>
                        </TableCell>
                        <TableCell class="text-xs text-muted-foreground tabular-nums">
                          {{ item.dueDate || '—' }}
                        </TableCell>
                        <TableCell class="text-right">
                          <div class="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              class="pressable"
                              :disabled="busyStudentId === item.studentId"
                              @click="markFullPaid(item)"
                            >
                              {{ t('payments.payFull') }}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              class="pressable"
                              :disabled="busyStudentId === item.studentId"
                              @click="editingItem = item"
                            >
                              {{ t('payments.partialPay') }}
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger as-child>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  class="pressable size-8 text-muted-foreground"
                                  :disabled="busyStudentId === item.studentId"
                                  aria-label="More actions"
                                >
                                  <Icon name="i-lucide-more-horizontal" class="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem @click="openAssignClass(item)">
                                  <Icon name="i-lucide-book-open" class="mr-2 size-4" />
                                  Assign Class
                                </DropdownMenuItem>
                                <DropdownMenuItem @click="navigateTo(`/admin/students/${item.studentId}`)">
                                  <Icon name="i-lucide-user" class="mr-2 size-4" />
                                  Student Profile
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  class="text-destructive focus:text-destructive"
                                  @click="requestRemoveStudent(item)"
                                >
                                  <Icon name="i-lucide-trash-2" class="mr-2 size-4" />
                                  Remove Student
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    </TransitionGroup>
                  </Transition>
                </Table>
              </Card>
            </div>
          </Transition>
        </TabsContent>
      </Tabs>
    </MotionReveal>

    <PaymentsPaymentDialog
      :item="editingItem"
      :month="selectedMonth"
      @close="editingItem = null"
      @saved="handleDialogSaved"
    />

    <PaymentsReceiptModal
      :receipt-id="viewingReceiptId"
      :initial-receipt="preloadedReceipt"
      @close="viewingReceiptId = null; preloadedReceipt = null"
    />

    <Dialog :open="Boolean(assigningClassItem)" @update:open="val => { if (!val) assigningClassItem = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Enroll Classes — {{ assigningClassItem?.fullName }}</DialogTitle>
          <DialogDescription>
            Select one or more classes for this student. Monthly tuition sums all enrolled classes.
          </DialogDescription>
        </DialogHeader>
        <div class="space-y-2">
          <div v-if="availableAssignClasses.length === 0" class="rounded-md border border-dashed px-3 py-3 text-xs text-muted-foreground">
            No classes available.
          </div>
          <div v-else class="max-h-60 divide-y overflow-y-auto rounded-lg border">
            <label
              v-for="cls in availableAssignClasses"
              :key="cls.id"
              class="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm transition-colors hover:bg-muted/40"
            >
              <div class="flex min-w-0 items-center gap-2.5">
                <input
                  type="checkbox"
                  :checked="selectedAssignClassIds.includes(cls.id)"
                  class="size-4 rounded border-input accent-primary"
                  @change="toggleAssignClassSelection(cls.id)"
                >
                <div class="min-w-0">
                  <p class="truncate font-medium">
                    {{ formatClassLabel(cls) }}
                  </p>
                  <p class="truncate text-xs text-muted-foreground">
                    {{ cls.schedule_time }}
                  </p>
                </div>
              </div>
              <span class="shrink-0 text-xs font-medium tabular-nums">
                {{ formatMoney(cls.price, cls.currency) }}
              </span>
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="assigningClass" @click="assigningClassItem = null">
            {{ t('common.cancel') }}
          </Button>
          <Button type="button" class="pressable" :disabled="assigningClass" @click="saveAssignClass">
            {{ assigningClass ? t('common.saving') : t('common.save') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(clearingItem)" @update:open="val => { if (!val && !clearing) clearingItem = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Clear Payment Record?</DialogTitle>
          <DialogDescription>
            This removes the {{ selectedMonth }} payment record and any receipts issued for <strong>{{ clearingItem?.fullName }}</strong>.
          </DialogDescription>
        </DialogHeader>
        <div
          v-if="clearingItem"
          class="space-y-1.5 rounded-lg border p-3 text-xs"
          :class="clearingItem.paidAmount > 0 ? 'border-amber-500/50 bg-amber-500/10' : 'bg-muted/30'"
        >
          <p v-if="clearingItem.paidAmount > 0" class="font-medium text-foreground">
            Recorded amount paid: <strong class="tabular-nums">{{ formatMoney(clearingItem.paidAmount, clearingItem.currency) }}</strong> ({{ formatPaymentMethod(clearingItem.paymentMethod) }})
          </p>
          <p v-if="clearingItem.latestReceiptNumber" class="font-mono text-muted-foreground">
            Receipt to be removed: {{ clearingItem.latestReceiptNumber }}
          </p>
          <p v-if="clearingItem.referenceNo" class="font-medium text-amber-700 dark:text-amber-400">
            Bank / ABA PayWay Reference # {{ clearingItem.referenceNo }} — clearing does not refund the bank transfer.
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="clearing" @click="clearingItem = null">
            {{ t('common.cancel') }}
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="clearing" @click="confirmClearPayment">
            {{ clearing ? 'Clearing...' : 'Confirm Clear' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(removingItem)" @update:open="val => { if (!val) removingItem = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove {{ removingItem?.fullName }}?</DialogTitle>
          <DialogDescription>
            Choose whether to deactivate this student from monthly billing or permanently delete their record.
          </DialogDescription>
        </DialogHeader>
        <div class="space-y-2.5 text-sm">
          <label class="flex cursor-pointer items-start gap-2.5 rounded-md border p-3">
            <input v-model="removeMode" type="radio" value="deactivate" class="mt-0.5 accent-primary">
            <div>
              <p class="font-medium">Remove from active payments (recommended)</p>
              <p class="text-xs text-muted-foreground">Marks the student inactive while keeping historical payment records.</p>
            </div>
          </label>
          <label class="flex cursor-pointer items-start gap-2.5 rounded-md border border-destructive/30 p-3">
            <input v-model="removeMode" type="radio" value="delete" class="mt-0.5 accent-destructive">
            <div>
              <p class="font-medium text-destructive">Delete student permanently</p>
              <p class="text-xs text-muted-foreground">Removes the student and all payment history.</p>
            </div>
          </label>
          <label
            v-if="removeMode === 'delete' && removingItem?.hasLinkedUser"
            class="flex cursor-pointer items-center gap-2 rounded-md border bg-muted/30 p-3 text-xs"
          >
            <input v-model="removeAlsoUser" type="checkbox" class="size-4 accent-primary">
            <span>Also delete linked Telegram login account</span>
          </label>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="removing" @click="removingItem = null">
            {{ t('common.cancel') }}
          </Button>
          <Button type="button" variant="destructive" class="pressable" :disabled="removing" @click="confirmRemoveStudent">
            {{ removing ? 'Processing...' : (removeMode === 'delete' ? 'Delete Permanently' : 'Deactivate Student') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
