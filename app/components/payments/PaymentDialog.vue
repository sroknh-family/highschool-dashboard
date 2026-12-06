<script setup lang="ts">
import type { PaymentItemDTO } from '#shared/types/domain'
import { resolvePaymentState } from '#shared/schemas/payments'
import { toast } from 'vue-sonner'

const props = defineProps<{
  item: PaymentItemDTO | null
  month: string
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const { formatPrice, formatClassLabel } = useFormatters()
const feeAmount = ref(0)
const paidAmount = ref(0)
const addAmount = ref<number | undefined>(undefined)
const note = ref('')
const saving = ref(false)

watch(() => props.item, (val) => {
  if (!val)
    return
  feeAmount.value = val.amount
  paidAmount.value = val.paidAmount
  addAmount.value = undefined
  note.value = val.note || ''
}, { immediate: true })

const preview = computed(() => resolvePaymentState(
  Number(feeAmount.value) || 0,
  Number(paidAmount.value) || 0,
))

function applyQuickAdd() {
  const extra = Number(addAmount.value) || 0
  if (extra <= 0)
    return
  paidAmount.value = Number(((Number(paidAmount.value) || 0) + extra).toFixed(2))
  addAmount.value = undefined
}

async function handleSave() {
  if (!props.item)
    return
  saving.value = true
  try {
    await $fetch('/api/payments', {
      method: 'POST',
      body: {
        studentId: props.item.studentId,
        month: props.month,
        amount: Number(feeAmount.value) || 0,
        paidAmount: Number(paidAmount.value) || 0,
        currency: props.item.currency || 'USD',
        note: note.value.trim() || null,
      },
    })
    toast.success(`Saved payment for ${props.item.fullName}`)
    emit('saved')
    emit('close')
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save payment')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="Boolean(item)" @update:open="val => { if (!val) emit('close') }">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Record Payment — {{ item?.fullName }}</DialogTitle>
        <DialogDescription>
          <template v-if="item?.classInfo">
            Class: {{ formatClassLabel(item.classInfo) }} ({{ formatPrice(item.classInfo.price, item.classInfo.currency) }}) ·
          </template>
          Month: {{ month }} · Enter a partial or full payment amount.
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSave">
        <div class="grid grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label for="pay-fee">Monthly Fee ({{ item?.currency || 'USD' }})</Label>
            <Input id="pay-fee" v-model.number="feeAmount" type="number" min="0" step="0.01" required />
          </div>
          <div class="space-y-1.5">
            <Label for="pay-paid">Paid So Far ({{ item?.currency || 'USD' }})</Label>
            <Input id="pay-paid" v-model.number="paidAmount" type="number" min="0" step="0.01" required />
          </div>
        </div>

        <div class="space-y-1.5 rounded-lg border bg-muted/30 p-3">
          <Label for="pay-quick-add" class="text-xs text-muted-foreground">
            Quick Add Payment (adds to Paid So Far)
          </Label>
          <div class="flex gap-2">
            <Input
              id="pay-quick-add"
              v-model.number="addAmount"
              type="number"
              min="0"
              step="0.01"
              placeholder="e.g. 40"
            />
            <Button type="button" variant="secondary" @click="applyQuickAdd">
              + Add
            </Button>
          </div>
          <div class="flex flex-wrap gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" @click="paidAmount = feeAmount">
              Set Full ({{ formatPrice(feeAmount, item?.currency) }})
            </Button>
            <Button type="button" variant="outline" size="sm" @click="paidAmount = 0">
              Reset to {{ formatPrice(0, item?.currency) }}
            </Button>
          </div>
        </div>

        <div class="space-y-2 rounded-lg border p-3 text-sm">
          <div class="flex items-center justify-between gap-2">
            <div>
              <span class="text-muted-foreground">Result: </span>
              <Badge
                :variant="preview.status === 'paid' ? 'default' : preview.status === 'partial' ? 'secondary' : 'destructive'"
                class="capitalize"
              >
                {{ preview.status }}
              </Badge>
            </div>
            <div class="font-medium">
              Remaining: <MotionAnimatedNumber :value="preview.remaining" currency />
            </div>
          </div>
          <MotionProgressBar
            :value="preview.paidAmount"
            :max="preview.amount"
            :tone="preview.status === 'paid' ? 'emerald' : preview.status === 'partial' ? 'amber' : 'destructive'"
          />
        </div>

        <div class="space-y-1.5">
          <Label for="pay-note">Note (optional)</Label>
          <Input id="pay-note" v-model="note" placeholder="e.g. Paid half in cash; $40 left" />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" @click="emit('close')">
            Cancel
          </Button>
          <Button type="submit" :disabled="saving">
            {{ saving ? 'Saving...' : 'Save Payment' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
