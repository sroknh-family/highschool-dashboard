<script setup lang="ts">
import type { ClassDTO, PaymentItemDTO, PaymentsMonthDTO, PaymentStatus } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const router = useRouter()
const { formatPrice, formatClassLabel } = useFormatters()

const selectedMonth = ref(new Date().toISOString().slice(0, 7))
const activeTab = ref<'all' | 'alerts'>(route.query.tab === 'alerts' ? 'alerts' : 'all')
const search = ref('')
const statusFilter = ref<'all' | PaymentStatus>('all')
const classFilter = ref<string>('all')
const statusOptions: ReadonlyArray<{ value: 'all' | PaymentStatus, label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'paid', label: 'Paid' },
  { value: 'partial', label: 'Partial' },
  { value: 'unpaid', label: 'Unpaid' },
]

watch(() => route.query.tab, (val) => {
  activeTab.value = val === 'alerts' ? 'alerts' : 'all'
})

watch(activeTab, (tab) => {
  const nextQuery = { ...route.query }
  if (tab === 'alerts')
    nextQuery.tab = 'alerts'
  else
    delete nextQuery.tab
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

useLiveTopics(['payments', 'students', 'classes'], () => {
  void refresh()
  void refreshClasses()
})

const editingItem = ref<PaymentItemDTO | null>(null)
const busyStudentId = ref<string | null>(null)
const recentlyUpdatedId = ref<string | null>(null)
let flashTimer: ReturnType<typeof setTimeout> | undefined

const assigningClassItem = ref<PaymentItemDTO | null>(null)
const selectedAssignClassId = ref('__none__')
const assigningClass = ref(false)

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
    if (statusFilter.value !== 'all' && item.status !== statusFilter.value)
      return false
    if (classFilter.value === 'none' && item.classId !== null)
      return false
    if (classFilter.value !== 'all' && classFilter.value !== 'none' && item.classId !== classFilter.value)
      return false
    if (
      q
      && !item.fullName.toLowerCase().includes(q)
      && !(item.note || '').toLowerCase().includes(q)
      && !(item.classInfo?.subject || '').toLowerCase().includes(q)
      && !(item.classInfo?.grade || '').toLowerCase().includes(q)
    ) {
      return false
    }
    return true
  })
})

const alertItems = computed(() => {
  return (data.value?.items ?? [])
    .filter(item => (item.status === 'unpaid' || item.status === 'partial') && item.remaining > 0)
    .sort((a, b) => {
      if (a.status !== b.status)
        return a.status === 'unpaid' ? -1 : 1
      return b.remaining - a.remaining
    })
})

const availableAssignClasses = computed(() => {
  const currentId = assigningClassItem.value?.classId
  return (classes.value ?? []).filter(c => c.active || c.id === currentId)
})

function statusBadgeVariant(status: PaymentStatus): 'default' | 'secondary' | 'destructive' {
  if (status === 'paid')
    return 'default'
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

  for (const row of monthData.items) {
    monthlyTotalExpected += row.amount
    monthlyTotalPaid += row.paidAmount
    monthlyTotalRemaining += row.remaining
    if (row.status === 'paid')
      paidCount++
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

async function markFullPaid(item: PaymentItemDTO) {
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
    const saved = await $fetch<{ id?: string, paid_at?: string | null }>('/api/payments', {
      method: 'POST',
      body: {
        studentId: item.studentId,
        month: selectedMonth.value,
        amount: item.amount,
        paidAmount: item.amount,
        currency: item.currency || 'USD',
        status: 'paid',
        note: item.note || null,
      },
    })
    if (saved?.id) {
      applyOptimisticItem(item.studentId, row => ({
        ...row,
        paymentId: saved.id ?? row.paymentId,
        paidAt: saved.paid_at ?? row.paidAt,
      }))
    }
    invalidateFetchCache('admin-summary')
    invalidateFetchCache(`student-${item.studentId}`)
    notifyLiveChange(['payments'])
    toast.success(`${item.fullName} marked as fully paid`)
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
    const saved = await $fetch<{ id?: string }>('/api/payments', {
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
    if (saved?.id) {
      applyOptimisticItem(item.studentId, row => ({
        ...row,
        paymentId: saved.id ?? row.paymentId,
      }))
    }
    invalidateFetchCache('admin-summary')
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
  }))
  triggerRowFlash(item.studentId)
  busyStudentId.value = item.studentId

  try {
    await $fetch(`/api/payments/${item.paymentId}`, { method: 'DELETE' })
    invalidateFetchCache('admin-summary')
    invalidateFetchCache(`student-${item.studentId}`)
    notifyLiveChange(['payments'])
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

async function handleDialogSaved() {
  const savedStudentId = editingItem.value?.studentId
  invalidateFetchCache('admin-summary')
  if (savedStudentId)
    invalidateFetchCache(`student-${savedStudentId}`)
  notifyLiveChange(['payments'])
  await refresh()
  if (savedStudentId)
    triggerRowFlash(savedStudentId)
}

function openAssignClass(item: PaymentItemDTO) {
  assigningClassItem.value = item
  selectedAssignClassId.value = item.classId ?? '__none__'
}

async function saveAssignClass() {
  const item = assigningClassItem.value
  if (!item)
    return
  const nextClassId = selectedAssignClassId.value === '__none__' ? null : selectedAssignClassId.value
  markLocalMutation()
  assigningClass.value = true
  try {
    await $fetch(`/api/students/${item.studentId}`, {
      method: 'PATCH',
      body: { class_id: nextClassId },
    })
    assigningClassItem.value = null
    invalidateFetchCache('admin-students')
    invalidateFetchCache(`student-${item.studentId}`)
    invalidateFetchCache('admin-summary')
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students', 'payments'])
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
    invalidateFetchCache('admin-students')
    invalidateFetchCache(`student-${item.studentId}`)
    invalidateFetchCache('admin-approvals')
    invalidateFetchCache('payments-')
    notifyLiveChange(['students', 'payments', 'approvals'])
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
      title="Payments"
      description="Track full payments, partial payments, and unpaid balances."
    >
      <template #actions>
        <Input v-model="selectedMonth" type="month" class="w-44" />
      </template>
    </MotionPageHeader>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load payments</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <div class="grid gap-4 sm:grid-cols-3">
      <MotionStatCard
        :title="`Collected (${selectedMonth})`"
        :value="data?.monthlyTotalPaid ?? 0"
        currency
        icon="i-lucide-wallet"
        :delay="40"
        :progress-value="data?.monthlyTotalPaid ?? 0"
        :progress-max="data?.monthlyTotalExpected ?? 0"
      >
        <template #subtitle>
          of <MotionAnimatedNumber :value="data?.monthlyTotalExpected ?? 0" currency /> expected
        </template>
      </MotionStatCard>

      <MotionStatCard
        title="Remaining Balance"
        :value="data?.monthlyTotalRemaining ?? 0"
        currency
        icon="i-lucide-coins"
        :delay="90"
      >
        <template #subtitle>
          <MotionAnimatedNumber :value="data?.paidCount ?? 0" /> paid ·
          <MotionAnimatedNumber :value="data?.partialCount ?? 0" /> partial ·
          <MotionAnimatedNumber :value="data?.unpaidCount ?? 0" /> unpaid
        </template>
      </MotionStatCard>

      <MotionStatCard
        title="Payment Alerts"
        :value="alertItems.length"
        icon="i-lucide-bell-ring"
        icon-class="text-amber-500"
        :delay="140"
      >
        <template #subtitle>
          Students who haven't paid in full
        </template>
      </MotionStatCard>
    </div>

    <MotionReveal :delay="160">
      <Tabs v-model="activeTab" class="space-y-4">
        <TabsList>
          <TabsTrigger value="all">
            All Students
          </TabsTrigger>
          <TabsTrigger value="alerts" class="gap-2">
            <span>Unpaid Alerts</span>
            <Transition name="fade-swap">
              <Badge v-if="alertItems.length > 0" variant="destructive" class="h-5 px-1.5 text-xs tabular-nums">
                <MotionAnimatedNumber :value="alertItems.length" />
              </Badge>
            </Transition>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="all" class="space-y-4">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                v-model="search"
                placeholder="Search student, class, or note..."
                class="sm:w-60"
              />
              <Select v-if="(classes?.length ?? 0) > 0" v-model="classFilter">
                <SelectTrigger class="sm:w-48">
                  <SelectValue placeholder="All Classes" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    All Classes
                  </SelectItem>
                  <SelectItem
                    v-for="cls in classes"
                    :key="cls.id"
                    :value="cls.id"
                  >
                    {{ formatClassLabel(cls) }}
                  </SelectItem>
                  <SelectItem value="none">
                    No Class
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <MotionFilterPills v-model="statusFilter" :options="statusOptions" />
          </div>

          <!-- Mobile cards -->
          <MotionCardSkeleton v-if="pending && !data" :count="3" class="md:hidden" />

          <TransitionGroup
            v-else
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
              @delete="deletePayment"
              @remove="requestRemoveStudent"
              @edit-class="openAssignClass"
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

          <!-- Desktop table -->
          <Card class="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Fee</TableHead>
                  <TableHead>Paid</TableHead>
                  <TableHead>Remaining</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead class="text-right">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <MotionTableSkeleton v-if="pending && !data" :columns="8" :rows="4" />
              <TransitionGroup
                v-else
                tag="tbody"
                name="list"
                data-slot="table-body"
                class="[&_tr:last-child]:border-0"
              >
                <TableRow
                  v-for="item in filteredItems"
                  :key="item.studentId"
                  :class="recentlyUpdatedId === item.studentId ? 'row-updated' : ''"
                >
                  <TableCell class="font-medium">
                    {{ item.fullName }}
                  </TableCell>
                  <TableCell>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors hover:bg-muted"
                      :class="item.classInfo ? 'border-border text-foreground' : 'border-dashed border-muted-foreground/40 text-muted-foreground'"
                      @click="openAssignClass(item)"
                    >
                      <span>{{ item.classInfo ? formatClassLabel(item.classInfo) : 'Set class' }}</span>
                    </button>
                  </TableCell>
                  <TableCell class="tabular-nums">
                    {{ formatPrice(item.amount, item.currency) }}
                  </TableCell>
                  <TableCell class="tabular-nums">
                    {{ formatPrice(item.paidAmount, item.currency) }}
                  </TableCell>
                  <TableCell class="font-medium tabular-nums">
                    {{ formatPrice(item.remaining, item.currency) }}
                  </TableCell>
                  <TableCell>
                    <Badge :variant="statusBadgeVariant(item.status)" class="capitalize">
                      {{ item.status }}
                    </Badge>
                  </TableCell>
                  <TableCell class="max-w-48 truncate text-muted-foreground">
                    {{ item.note || '—' }}
                  </TableCell>
                  <TableCell class="text-right">
                    <div class="flex flex-wrap justify-end gap-1.5">
                      <Button
                        v-if="item.status !== 'paid'"
                        size="sm"
                        class="pressable"
                        :disabled="busyStudentId === item.studentId"
                        @click="markFullPaid(item)"
                      >
                        Pay Full
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        class="pressable"
                        :disabled="busyStudentId === item.studentId"
                        @click="editingItem = item"
                      >
                        Partial Pay
                      </Button>
                      <Button
                        v-if="item.status !== 'unpaid'"
                        size="sm"
                        variant="ghost"
                        class="pressable"
                        :disabled="busyStudentId === item.studentId"
                        @click="markUnpaid(item)"
                      >
                        Mark Unpaid
                      </Button>
                      <Button
                        v-if="item.paymentId"
                        size="sm"
                        variant="ghost"
                        class="pressable text-muted-foreground"
                        :disabled="busyStudentId === item.studentId"
                        @click="deletePayment(item)"
                      >
                        Clear
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        class="pressable text-destructive"
                        :disabled="busyStudentId === item.studentId"
                        @click="requestRemoveStudent(item)"
                      >
                        Remove
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                <TableRow v-if="filteredItems.length === 0" key="empty-all-desktop">
                  <TableCell colspan="8" class="py-10 text-center text-muted-foreground">
                    {{ search || statusFilter !== 'all' || classFilter !== 'all' ? 'No students match your filter.' : 'No active students found.' }}
                  </TableCell>
                </TableRow>
              </TransitionGroup>
            </Table>
          </Card>
        </TabsContent>

        <TabsContent value="alerts" class="space-y-4">
          <Transition name="fade-swap" mode="out-in">
            <div
              v-if="(!pending || Boolean(data)) && alertItems.length > 0"
              key="alerts-banner"
              role="status"
              class="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
            >
              <MotionStateIllustration name="alert" size="sm" class="mt-0.5 text-destructive" />
              <div class="min-w-0 space-y-0.5">
                <p class="font-medium text-destructive">
                  <MotionAnimatedNumber :value="alertItems.length" /> student(s) haven't paid in full for {{ selectedMonth }}
                </p>
                <p class="text-destructive/90">
                  Total remaining balance to collect: <strong class="font-semibold"><MotionAnimatedNumber :value="data?.monthlyTotalRemaining ?? 0" currency /></strong>.
                </p>
              </div>
            </div>
          </Transition>

          <Transition name="fade-swap" mode="out-in">
            <MotionEmptyState
              v-if="(!pending || Boolean(data)) && alertItems.length === 0"
              key="alerts-clear"
              illustration="all-paid"
              card
              :title="`Everyone has paid in full for ${selectedMonth}!`"
              description="There are no unpaid or partial balances remaining."
            />

            <div v-else key="alerts-list" class="space-y-4">
              <!-- Mobile cards for alerts -->
              <MotionCardSkeleton v-if="pending && !data" :count="3" class="md:hidden" />

              <TransitionGroup
                v-else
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
                />
              </TransitionGroup>

              <!-- Desktop table for alerts -->
              <Card class="hidden overflow-hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Contact</TableHead>
                      <TableHead>Paid / Fee</TableHead>
                      <TableHead>Remaining</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Note</TableHead>
                      <TableHead class="text-right">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <MotionTableSkeleton v-if="pending && !data" :columns="7" :rows="4" />
                  <TransitionGroup
                    v-else
                    tag="tbody"
                    name="list"
                    data-slot="table-body"
                    class="[&_tr:last-child]:border-0"
                  >
                    <TableRow
                      v-for="item in alertItems"
                      :key="item.studentId"
                      :class="recentlyUpdatedId === item.studentId ? 'row-updated' : ''"
                    >
                      <TableCell class="font-medium">
                        <div>{{ item.fullName }}</div>
                        <Badge v-if="item.classInfo" variant="outline" class="mt-1 text-[11px] font-normal">
                          {{ formatClassLabel(item.classInfo) }}
                        </Badge>
                      </TableCell>
                      <TableCell class="text-muted-foreground">
                        {{ item.contact || '—' }}
                      </TableCell>
                      <TableCell class="tabular-nums">
                        {{ formatPrice(item.paidAmount, item.currency) }} / {{ formatPrice(item.amount, item.currency) }}
                      </TableCell>
                      <TableCell class="font-semibold text-destructive tabular-nums">
                        {{ formatPrice(item.remaining, item.currency) }}
                      </TableCell>
                      <TableCell>
                        <Badge :variant="statusBadgeVariant(item.status)" class="capitalize">
                          {{ item.status }}
                        </Badge>
                      </TableCell>
                      <TableCell class="max-w-48 truncate text-muted-foreground">
                        {{ item.note || '—' }}
                      </TableCell>
                      <TableCell class="text-right">
                        <div class="flex flex-wrap justify-end gap-1.5">
                          <Button
                            size="sm"
                            class="pressable"
                            :disabled="busyStudentId === item.studentId"
                            @click="markFullPaid(item)"
                          >
                            Pay Full
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            class="pressable"
                            :disabled="busyStudentId === item.studentId"
                            @click="editingItem = item"
                          >
                            Partial Pay
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            class="pressable text-destructive"
                            :disabled="busyStudentId === item.studentId"
                            @click="requestRemoveStudent(item)"
                          >
                            Remove
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  </TransitionGroup>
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
      @saved="handleDialogSaved()"
    />

    <Dialog :open="Boolean(assigningClassItem)" @update:open="val => { if (!val) assigningClassItem = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign Class — {{ assigningClassItem?.fullName }}</DialogTitle>
          <DialogDescription>
            Choose a class to automatically set this student's default monthly fee.
          </DialogDescription>
        </DialogHeader>
        <div class="space-y-3 py-1">
          <div class="space-y-2">
            <Label for="payment-assign-class">Class</Label>
            <Select v-model="selectedAssignClassId">
              <SelectTrigger id="payment-assign-class" class="w-full">
                <SelectValue placeholder="No class" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  No class ($0 default)
                </SelectItem>
                <SelectItem
                  v-for="cls in availableAssignClasses"
                  :key="cls.id"
                  :value="cls.id"
                >
                  {{ formatClassLabel(cls) }} · {{ formatPrice(cls.price, cls.currency) }} ({{ cls.schedule_time }})
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p v-if="assigningClassItem?.paymentId" class="text-xs text-muted-foreground">
            This student already has a saved payment row for {{ selectedMonth }}. Updating their class sets future months' fees automatically (use Partial Pay to adjust this month if needed).
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="assigningClass" @click="assigningClassItem = null">
            Cancel
          </Button>
          <Button type="button" class="pressable" :disabled="assigningClass" @click="saveAssignClass">
            {{ assigningClass ? 'Saving...' : 'Save Class' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog :open="Boolean(removingItem)" @update:open="val => { if (!val) removingItem = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove {{ removingItem?.fullName }}?</DialogTitle>
          <DialogDescription>
            Choose whether to hide this student from active monthly payments or delete their student record permanently.
          </DialogDescription>
        </DialogHeader>

        <div class="space-y-2">
          <label class="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm">
            <input v-model="removeMode" type="radio" value="deactivate" class="mt-0.5 accent-primary">
            <div>
              <p class="font-medium">Hide from Payments (Deactivate)</p>
              <p class="text-xs text-muted-foreground">
                Keeps past payment history and Telegram approval, and stops billing this student in Payments.
              </p>
            </div>
          </label>

          <label class="flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm">
            <input v-model="removeMode" type="radio" value="delete" class="mt-0.5 accent-destructive">
            <div>
              <p class="font-medium text-destructive">Delete Student Permanently</p>
              <p class="text-xs text-muted-foreground">
                Permanently removes this student and all of their payment history.
              </p>
            </div>
          </label>

          <label
            v-if="removeMode === 'delete' && removingItem?.hasLinkedUser"
            class="flex cursor-pointer items-center gap-2 rounded-md border bg-muted/30 p-3 text-sm"
          >
            <input v-model="removeAlsoUser" type="checkbox" class="size-4 rounded border-input accent-primary">
            <span>Also delete linked Telegram login account</span>
          </label>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" :disabled="removing" @click="removingItem = null">
            Cancel
          </Button>
          <Button
            type="button"
            :variant="removeMode === 'delete' ? 'destructive' : 'default'"
            class="pressable"
            :disabled="removing"
            @click="confirmRemoveStudent"
          >
            {{ removing ? 'Removing...' : (removeMode === 'delete' ? 'Delete Permanently' : 'Remove from Payments') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
