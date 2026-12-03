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

const { data, pending, error, refresh } = await useFetch<PaymentsMonthDTO>('/api/payments', {
  query: computed(() => ({ month: selectedMonth.value })),
})

const editingItem = ref<PaymentItemDTO | null>(null)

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

async function markFullPaid(item: PaymentItemDTO) {
  try {
    await $fetch('/api/payments', {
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
    toast.success(`${item.fullName} marked as fully paid`)
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update payment')
  }
}

async function markUnpaid(item: PaymentItemDTO) {
  try {
    await $fetch('/api/payments', {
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
    toast.success(`${item.fullName} reset to unpaid`)
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update payment')
  }
}

async function deletePayment(item: PaymentItemDTO) {
  if (!item.paymentId)
    return
  try {
    await $fetch(`/api/payments/${item.paymentId}`, { method: 'DELETE' })
    toast.success('Payment record removed')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to delete payment')
  }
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
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <div class="grid gap-4 sm:grid-cols-3">
      <Card>
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Collected ({{ selectedMonth }})
          </CardTitle>
          <Icon name="i-lucide-wallet" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            ${{ data?.monthlyTotalPaid ?? 0 }}
          </div>
          <p class="text-xs text-muted-foreground">
            of ${{ data?.monthlyTotalExpected ?? 0 }} expected
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Remaining Balance
          </CardTitle>
          <Icon name="i-lucide-coins" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            ${{ data?.monthlyTotalRemaining ?? 0 }}
          </div>
          <p class="text-xs text-muted-foreground">
            {{ data?.paidCount ?? 0 }} paid · {{ data?.partialCount ?? 0 }} partial · {{ data?.unpaidCount ?? 0 }} unpaid
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Payment Alerts
          </CardTitle>
          <Icon name="i-lucide-bell-ring" class="size-4 text-amber-500" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            {{ alertItems.length }}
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
          <Badge v-if="alertItems.length > 0" variant="destructive" class="h-5 px-1.5 text-xs">
            {{ alertItems.length }}
          </Badge>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="all" class="space-y-4">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Input
            v-model="search"
            placeholder="Search student or note..."
            class="max-w-xs"
          />
          <div class="flex flex-wrap gap-1.5">
            <Button
              v-for="opt in (['all', 'paid', 'partial', 'unpaid'] as const)"
              :key="opt"
              size="sm"
              class="capitalize"
              :variant="statusFilter === opt ? 'default' : 'outline'"
              @click="statusFilter = opt"
            >
              {{ opt }}
            </Button>
          </div>
        </div>

        <Card>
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
            <TableBody>
              <TableRow v-if="pending">
                <TableCell colspan="7" class="py-8 text-center text-muted-foreground">
                  Loading payments...
                </TableCell>
              </TableRow>
              <TableRow v-for="item in filteredItems" v-else :key="item.studentId">
                <TableCell class="font-medium">
                  {{ item.fullName }}
                </TableCell>
                <TableCell>${{ item.amount }}</TableCell>
                <TableCell>${{ item.paidAmount }}</TableCell>
                <TableCell class="font-medium">
                  ${{ item.remaining }}
                </TableCell>
                <TableCell>
                  <Badge :variant="statusBadgeVariant(item.status)" class="capitalize">
                    {{ item.status }}
                  </Badge>
                </TableCell>
                <TableCell class="text-muted-foreground">
                  {{ item.note || '—' }}
                </TableCell>
                <TableCell class="text-right">
                  <div class="flex flex-wrap justify-end gap-1.5">
                    <Button
                      v-if="item.status !== 'paid'"
                      size="sm"
                      @click="markFullPaid(item)"
                    >
                      Pay Full
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      @click="editingItem = item"
                    >
                      Partial Pay
                    </Button>
                    <Button
                      v-if="item.status !== 'unpaid'"
                      size="sm"
                      variant="ghost"
                      @click="markUnpaid(item)"
                    >
                      Mark Unpaid
                    </Button>
                    <Button
                      v-if="item.paymentId"
                      size="sm"
                      variant="ghost"
                      class="text-destructive"
                      @click="deletePayment(item)"
                    >
                      Delete
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
              <TableRow v-if="!pending && filteredItems.length === 0">
                <TableCell colspan="7" class="py-8 text-center text-muted-foreground">
                  {{ search || statusFilter !== 'all' ? 'No students match your filter.' : 'No active students found.' }}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      </TabsContent>

      <TabsContent value="alerts" class="space-y-4">
        <Alert v-if="!pending && alertItems.length > 0" variant="destructive">
          <Icon name="i-lucide-alert-triangle" class="size-4" />
          <AlertTitle>{{ alertItems.length }} student(s) haven't paid in full for {{ selectedMonth }}</AlertTitle>
          <AlertDescription>
            Total remaining balance to collect: <strong>${{ data?.monthlyTotalRemaining ?? 0 }}</strong>.
          </AlertDescription>
        </Alert>

        <Card v-if="!pending && alertItems.length === 0">
          <CardContent class="flex flex-col items-center gap-2 py-10 text-center">
            <Icon name="i-lucide-check-circle-2" class="size-8 text-emerald-500" />
            <p class="font-medium">
              Everyone has paid in full for {{ selectedMonth }}!
            </p>
            <p class="text-sm text-muted-foreground">
              There are no unpaid or partial balances remaining.
            </p>
          </CardContent>
        </Card>

        <Card v-else>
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
            <TableBody>
              <TableRow v-if="pending">
                <TableCell colspan="7" class="py-8 text-center text-muted-foreground">
                  Checking unpaid balances...
                </TableCell>
              </TableRow>
              <TableRow v-for="item in alertItems" v-else :key="item.studentId">
                <TableCell class="font-medium">
                  {{ item.fullName }}
                </TableCell>
                <TableCell class="text-muted-foreground">
                  {{ item.contact || '—' }}
                </TableCell>
                <TableCell>${{ item.paidAmount }} / ${{ item.amount }}</TableCell>
                <TableCell class="font-semibold text-destructive">
                  ${{ item.remaining }}
                </TableCell>
                <TableCell>
                  <Badge :variant="statusBadgeVariant(item.status)" class="capitalize">
                    {{ item.status }}
                  </Badge>
                </TableCell>
                <TableCell class="text-muted-foreground">
                  {{ item.note || '—' }}
                </TableCell>
                <TableCell class="text-right">
                  <div class="flex flex-wrap justify-end gap-1.5">
                    <Button size="sm" @click="markFullPaid(item)">
                      Pay Full
                    </Button>
                    <Button size="sm" variant="outline" @click="editingItem = item">
                      Partial Pay
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      </TabsContent>
    </Tabs>

    <PaymentsPaymentDialog
      :item="editingItem"
      :month="selectedMonth"
      @close="editingItem = null"
      @saved="refresh()"
    />
  </div>
</template>
