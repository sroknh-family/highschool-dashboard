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
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">
          Payments
        </h1>
        <p class="text-sm text-muted-foreground">
          Track full payments, partial payments, and unpaid balances.
        </p>
      </div>
      <div class="flex items-center gap-3">
        <Input v-model="selectedMonth" type="month" class="w-44" />
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load payments</AlertTitle>
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <div class="grid gap-4 sm:grid-cols-3">
      <Card class="transition-colors hover:border-foreground/20">
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Collected ({{ selectedMonth }})
          </CardTitle>
          <Icon name="i-lucide-wallet" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            <MotionAnimatedNumber :value="data?.monthlyTotalPaid ?? 0" currency />
          </div>
          <p class="text-xs text-muted-foreground">
            of <MotionAnimatedNumber :value="data?.monthlyTotalExpected ?? 0" currency /> expected
          </p>
          <MotionProgressBar
            :value="data?.monthlyTotalPaid ?? 0"
            :max="data?.monthlyTotalExpected ?? 0"
            class="mt-3"
          />
        </CardContent>
      </Card>

      <Card class="transition-colors hover:border-foreground/20">
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Remaining Balance
          </CardTitle>
          <Icon name="i-lucide-coins" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            <MotionAnimatedNumber :value="data?.monthlyTotalRemaining ?? 0" currency />
          </div>
          <p class="text-xs text-muted-foreground tabular-nums">
            <MotionAnimatedNumber :value="data?.paidCount ?? 0" /> paid ·
            <MotionAnimatedNumber :value="data?.partialCount ?? 0" /> partial ·
            <MotionAnimatedNumber :value="data?.unpaidCount ?? 0" /> unpaid
          </p>
        </CardContent>
      </Card>

      <Card class="transition-colors hover:border-foreground/20">
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Payment Alerts
          </CardTitle>
          <Icon name="i-lucide-bell-ring" class="size-4 text-amber-500" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            <MotionAnimatedNumber :value="alertItems.length" />
          </div>
          <p class="text-xs text-muted-foreground">
            Students who haven't paid in full
          </p>
        </CardContent>
      </Card>
    </div>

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
          <div class="flex flex-wrap gap-1.5">
            <Button
              v-for="opt in (['all', 'paid', 'partial', 'unpaid'] as const)"
              :key="opt"
              size="sm"
              class="pressable capitalize"
              :variant="statusFilter === opt ? 'default' : 'outline'"
              @click="statusFilter = opt"
            >
              {{ opt }}
            </Button>
          </div>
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
          <Card
            v-for="item in filteredItems"
            :key="item.studentId"
            class="transition-colors"
            :class="recentlyUpdatedId === item.studentId ? 'row-updated border-emerald-500/40' : ''"
          >
            <CardContent class="space-y-3 p-4">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="truncate font-medium">
                    {{ item.fullName }}
                  </p>
                  <p v-if="item.note" class="mt-0.5 text-xs text-muted-foreground">
                    {{ item.note }}
                  </p>
                </div>
                <Badge :variant="statusBadgeVariant(item.status)" class="shrink-0 capitalize">
                  {{ item.status }}
                </Badge>
              </div>

              <div class="space-y-1.5">
                <div class="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                  <span>Paid ${{ item.paidAmount }} of ${{ item.amount }}</span>
                  <span class="font-medium text-foreground">
                    ${{ item.remaining }} left
                  </span>
                </div>
                <MotionProgressBar
                  :value="item.paidAmount"
                  :max="item.amount"
                  :tone="item.status === 'paid' ? 'emerald' : item.status === 'partial' ? 'amber' : 'destructive'"
                />
              </div>

              <div class="flex flex-wrap gap-2 pt-1">
                <Button
                  v-if="item.status !== 'paid'"
                  size="sm"
                  class="pressable flex-1"
                  :disabled="busyStudentId === item.studentId"
                  @click="markFullPaid(item)"
                >
                  {{ busyStudentId === item.studentId ? 'Updating...' : 'Pay Full' }}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  class="pressable flex-1"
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
            </CardContent>
          </Card>

          <Card v-if="filteredItems.length === 0" key="empty-all-mobile">
            <CardContent class="flex flex-col items-center gap-2 py-8 text-center">
              <MotionStateIllustration name="empty-students" size="md" />
              <p class="text-sm text-muted-foreground">
                {{ search || statusFilter !== 'all' ? 'No students match your filter.' : 'No active students found.' }}
              </p>
            </CardContent>
          </Card>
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
          <Card v-if="(!pending || Boolean(data)) && alertItems.length === 0" key="alerts-clear">
            <CardContent class="flex flex-col items-center gap-3 py-10 text-center">
              <MotionStateIllustration name="all-paid" size="lg" />
              <div class="space-y-1">
                <p class="font-medium">
                  Everyone has paid in full for {{ selectedMonth }}!
                </p>
                <p class="text-sm text-muted-foreground">
                  There are no unpaid or partial balances remaining.
                </p>
              </div>
            </CardContent>
          </Card>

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
              <Card
                v-for="item in alertItems"
                :key="item.studentId"
                class="transition-colors"
                :class="recentlyUpdatedId === item.studentId ? 'row-updated border-emerald-500/40' : ''"
              >
                <CardContent class="space-y-3 p-4">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <p class="truncate font-medium">
                        {{ item.fullName }}
                      </p>
                      <p class="text-xs text-muted-foreground">
                        {{ item.contact || 'No contact on file' }}
                      </p>
                    </div>
                    <Badge :variant="statusBadgeVariant(item.status)" class="shrink-0 capitalize">
                      {{ item.status }}
                    </Badge>
                  </div>

                  <div class="space-y-1.5">
                    <div class="flex items-center justify-between text-xs tabular-nums">
                      <span class="text-muted-foreground">Paid ${{ item.paidAmount }} / ${{ item.amount }}</span>
                      <span class="font-semibold text-destructive">${{ item.remaining }} left</span>
                    </div>
                    <MotionProgressBar
                      :value="item.paidAmount"
                      :max="item.amount"
                      :tone="item.status === 'partial' ? 'amber' : 'destructive'"
                    />
                  </div>

                  <p v-if="item.note" class="text-xs text-muted-foreground">
                    {{ item.note }}
                  </p>

                  <div class="flex gap-2 pt-1">
                    <Button
                      size="sm"
                      class="pressable flex-1"
                      :disabled="busyStudentId === item.studentId"
                      @click="markFullPaid(item)"
                    >
                      {{ busyStudentId === item.studentId ? 'Updating...' : 'Pay Full' }}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      class="pressable flex-1"
                      :disabled="busyStudentId === item.studentId"
                      @click="editingItem = item"
                    >
                      Partial Pay
                    </Button>
                  </div>
                </CardContent>
              </Card>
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

    <PaymentsPaymentDialog
      :item="editingItem"
      :month="selectedMonth"
      @close="editingItem = null"
      @saved="handleDialogSaved()"
    />
  </div>
</template>
