<script setup lang="ts">
import type { PaymentItemDTO, PaymentsMonthDTO, PaymentStatus } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const route = useRoute()
const router = useRouter()

const selectedMonth = ref(new Date().toISOString().slice(0, 7))
const activeTab = ref<'all' | 'alerts'>(route.query.tab === 'alerts' ? 'alerts' : 'all')
const search = ref('')
const statusFilter = ref<'all' | PaymentStatus>('all')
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

useLiveTopics(['payments', 'students'], () => refresh())

const editingItem = ref<PaymentItemDTO | null>(null)
const busyStudentId = ref<string | null>(null)
const recentlyUpdatedId = ref<string | null>(null)
let flashTimer: ReturnType<typeof setTimeout> | undefined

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
    if (q && !item.fullName.toLowerCase().includes(q) && !(item.note || '').toLowerCase().includes(q))
      return false
    return true
  })
})

const alertItems = computed(() => {
  return (data.value?.items ?? [])
    .filter(item => item.status === 'unpaid' || item.status === 'partial')
    .sort((a, b) => {
      if (a.status !== b.status)
        return a.status === 'unpaid' ? -1 : 1
      return b.remaining - a.remaining
    })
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
            <Input
              v-model="search"
              placeholder="Search student or note..."
              class="sm:max-w-xs"
            />
            <MotionFilterPills v-model="statusFilter" :options="statusOptions" />
          </div>

          <!-- Mobile cards -->
          <div v-if="pending && !data" class="space-y-3 md:hidden">
            <Skeleton v-for="i in 3" :key="i" class="h-32 w-full rounded-xl" />
          </div>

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
            />

            <MotionEmptyState
              v-if="filteredItems.length === 0"
              key="empty-all-mobile"
              illustration="empty-students"
              size="md"
              card
              :description="search || statusFilter !== 'all' ? 'No students match your filter.' : 'No active students found.'"
            />
          </TransitionGroup>

          <!-- Desktop table -->
          <Card class="hidden overflow-hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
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
              <TableBody v-if="pending && !data">
                <TableRow>
                  <TableCell colspan="7" class="py-8 text-center text-muted-foreground">
                    Loading payments...
                  </TableCell>
                </TableRow>
              </TableBody>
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
                  <TableCell class="tabular-nums">
                    ${{ item.amount }}
                  </TableCell>
                  <TableCell class="tabular-nums">
                    ${{ item.paidAmount }}
                  </TableCell>
                  <TableCell class="font-medium tabular-nums">
                    ${{ item.remaining }}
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
                        class="pressable text-destructive"
                        :disabled="busyStudentId === item.studentId"
                        @click="deletePayment(item)"
                      >
                        Delete
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                <TableRow v-if="filteredItems.length === 0" key="empty-all-desktop">
                  <TableCell colspan="7" class="py-10 text-center text-muted-foreground">
                    {{ search || statusFilter !== 'all' ? 'No students match your filter.' : 'No active students found.' }}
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
              <div v-if="pending && !data" class="space-y-3 md:hidden">
                <Skeleton v-for="i in 3" :key="i" class="h-32 w-full rounded-xl" />
              </div>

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
                  <TableBody v-if="pending && !data">
                    <TableRow>
                      <TableCell colspan="7" class="py-8 text-center text-muted-foreground">
                        Checking unpaid balances...
                      </TableCell>
                    </TableRow>
                  </TableBody>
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
                        {{ item.fullName }}
                      </TableCell>
                      <TableCell class="text-muted-foreground">
                        {{ item.contact || '—' }}
                      </TableCell>
                      <TableCell class="tabular-nums">
                        ${{ item.paidAmount }} / ${{ item.amount }}
                      </TableCell>
                      <TableCell class="font-semibold text-destructive tabular-nums">
                        ${{ item.remaining }}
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
  </div>
</template>
