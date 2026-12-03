<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

interface PaymentItem {
  paymentId: string | null
  studentId: string
  fullName: string
  amount: number
  currency: string
  status: 'paid' | 'unpaid'
  paidAt: string | null
  note: string
}

interface PaymentsResponse {
  month: string
  period: string
  monthlyTotalPaid: number
  items: PaymentItem[]
}

const selectedMonth = ref(new Date().toISOString().slice(0, 7))
const { data, pending, error, refresh } = await useFetch<PaymentsResponse>('/api/payments', {
  query: computed(() => ({ month: selectedMonth.value })),
})

const editingItem = ref<PaymentItem | null>(null)
const editAmount = ref(80)
const editNote = ref('')
const editStatus = ref<'paid' | 'unpaid'>('paid')
const saving = ref(false)

async function togglePaid(item: PaymentItem) {
  const nextStatus = item.status === 'paid' ? 'unpaid' : 'paid'
  try {
    await $fetch('/api/payments', {
      method: 'POST',
      body: {
        studentId: item.studentId,
        month: selectedMonth.value,
        amount: item.amount,
        currency: item.currency || 'USD',
        status: nextStatus,
        note: item.note || null,
      },
    })
    toast.success(`${item.fullName} marked as ${nextStatus}`)
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to update payment')
  }
}

function openEdit(item: PaymentItem) {
  editingItem.value = item
  editAmount.value = item.amount
  editNote.value = item.note || ''
  editStatus.value = item.status
}

async function saveEdit() {
  if (!editingItem.value)
    return
  saving.value = true
  try {
    await $fetch('/api/payments', {
      method: 'POST',
      body: {
        studentId: editingItem.value.studentId,
        month: selectedMonth.value,
        amount: Number(editAmount.value) || 0,
        currency: editingItem.value.currency || 'USD',
        status: editStatus.value,
        note: editNote.value.trim() || null,
      },
    })
    editingItem.value = null
    toast.success('Payment saved')
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save payment')
  }
  finally {
    saving.value = false
  }
}

async function deletePayment(item: PaymentItem) {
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
          Track monthly tuition status and totals.
        </p>
      </div>
      <div class="flex items-center gap-3">
        <Input v-model="selectedMonth" type="month" class="w-44" />
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Card>
      <CardHeader class="flex flex-row items-center justify-between pb-2">
        <CardTitle class="text-sm font-medium">
          Collected in {{ selectedMonth }}
        </CardTitle>
        <span class="text-2xl font-bold">${{ data?.monthlyTotalPaid ?? 0 }}</span>
      </CardHeader>
    </Card>

    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Student</TableHead>
            <TableHead>Amount</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Note</TableHead>
            <TableHead class="text-right">
              Action
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-if="pending">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              Loading payments...
            </TableCell>
          </TableRow>
          <TableRow v-for="item in (data?.items ?? [])" v-else :key="item.studentId">
            <TableCell class="font-medium">
              {{ item.fullName }}
            </TableCell>
            <TableCell>${{ item.amount }}</TableCell>
            <TableCell>
              <Badge :variant="item.status === 'paid' ? 'default' : 'destructive'" class="capitalize">
                {{ item.status }}
              </Badge>
            </TableCell>
            <TableCell class="text-muted-foreground">
              {{ item.note || '—' }}
            </TableCell>
            <TableCell class="text-right">
              <div class="flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="outline" @click="togglePaid(item)">
                  {{ item.status === 'paid' ? 'Mark Unpaid' : 'Mark Paid' }}
                </Button>
                <Button size="sm" variant="ghost" @click="openEdit(item)">
                  Edit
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
          <TableRow v-if="!pending && (data?.items.length ?? 0) === 0">
            <TableCell colspan="5" class="py-8 text-center text-muted-foreground">
              No active students found.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>

    <Dialog :open="Boolean(editingItem)" @update:open="val => { if (!val) editingItem = null }">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Payment — {{ editingItem?.fullName }}</DialogTitle>
          <DialogDescription>Month: {{ selectedMonth }}</DialogDescription>
        </DialogHeader>
        <form class="space-y-4" @submit.prevent="saveEdit">
          <div class="space-y-2">
            <Label for="pay-amount">Amount (USD)</Label>
            <Input id="pay-amount" v-model.number="editAmount" type="number" min="0" step="0.01" required />
          </div>
          <div class="space-y-2">
            <Label for="pay-status">Status</Label>
            <Select v-model="editStatus">
              <SelectTrigger id="pay-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="paid">
                  Paid
                </SelectItem>
                <SelectItem value="unpaid">
                  Unpaid
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-2">
            <Label for="pay-note">Note (optional)</Label>
            <Input id="pay-note" v-model="editNote" placeholder="e.g. Bank transfer" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" @click="editingItem = null">
              Cancel
            </Button>
            <Button type="submit" :disabled="saving">
              {{ saving ? 'Saving...' : 'Save' }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
</template>
