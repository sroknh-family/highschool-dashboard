<script setup lang="ts">
import type { PaymentAlertItemDTO, PaymentItemDTO, PaymentMethod, ReceiptDTO } from '#shared/types/domain'
import { resolvePaymentState } from '#shared/schemas/payments'
import { calculateEffectiveTuition } from '#shared/utils/tuition'
import { toast } from 'vue-sonner'

type EditablePayment = PaymentItemDTO | PaymentAlertItemDTO

const props = defineProps<{
  item: EditablePayment | null
  month: string
}>()

const emit = defineEmits<{
  close: []
  saved: [receipt?: ReceiptDTO | null]
}>()

const { t } = useLocale()
const { settings } = useSchoolSettings()
const { formatPrice, formatMoney, formatClassLabel } = useFormatters()

const baseAmount = ref(0)
const discountAmount = ref(0)
const adjustmentAmount = ref(0)
const isWaived = ref(false)
const paidAmount = ref(0)
const addAmount = ref<number | undefined>(undefined)
const paymentMethod = ref<PaymentMethod>('cash')
const paymentDate = ref('')
const dueDate = ref('')
const referenceNo = ref('')
const note = ref('')
const saving = ref(false)

const enabledMethods = computed<PaymentMethod[]>(() => {
  const configured = settings.value.payment_methods
  return configured && configured.length > 0 ? [...configured] : ['cash', 'bank_transfer', 'khqr']
})

watch(() => props.item, (val) => {
  if (!val)
    return
  baseAmount.value = val.baseAmount ?? val.amount ?? 0
  discountAmount.value = val.discountAmount ?? 0
  adjustmentAmount.value = val.adjustmentAmount ?? 0
  isWaived.value = val.status === 'waived'
  paidAmount.value = val.paidAmount ?? 0
  addAmount.value = undefined
  paymentMethod.value = val.paymentMethod || 'cash'
  paymentDate.value = 'paidAt' in val && val.paidAt ? val.paidAt.slice(0, 10) : new Date().toISOString().slice(0, 10)
  dueDate.value = val.dueDate || ''
  referenceNo.value = val.referenceNo || ''
  note.value = val.note || ''
}, { immediate: true })

const calculatedFee = computed(() => {
  return calculateEffectiveTuition({
    classPrice: Number(baseAmount.value) || 0,
    discountAmount: Number(discountAmount.value) || 0,
    adjustmentAmount: Number(adjustmentAmount.value) || 0,
    isFreeTuition: isWaived.value,
  })
})

const preview = computed(() => {
  if (isWaived.value) {
    return resolvePaymentState(0, 0, 'waived')
  }
  return resolvePaymentState(
    calculatedFee.value.netAmount,
    Number(paidAmount.value) || 0,
    undefined,
    dueDate.value ? { dueDate: dueDate.value } : undefined,
  )
})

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
  markLocalMutation()
  saving.value = true
  try {
    const res = await $fetch<{ receipt?: ReceiptDTO | null }>('/api/payments', {
      method: 'POST',
      body: {
        studentId: props.item.studentId,
        month: props.month,
        baseAmount: Number(baseAmount.value) || 0,
        discountAmount: Number(discountAmount.value) || 0,
        adjustmentAmount: Number(adjustmentAmount.value) || 0,
        amount: preview.value.amount,
        paidAmount: preview.value.paidAmount,
        currency: props.item.currency || 'USD',
        status: isWaived.value ? 'waived' : preview.value.status,
        paymentMethod: paymentMethod.value,
        paymentDate: paymentDate.value ? `${paymentDate.value}T12:00:00.000Z` : null,
        dueDate: dueDate.value || null,
        referenceNo: referenceNo.value.trim() || null,
        note: note.value.trim() || null,
      },
    })
    toast.success(`Saved payment for ${props.item.fullName}`)
    emit('saved', res?.receipt ?? null)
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
    <DialogContent class="max-h-[92svh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ t('dashboard.recordPayment') }} — {{ item?.fullName }}</DialogTitle>
        <DialogDescription>
          <template v-if="item?.classInfo">
            {{ formatClassLabel(item.classInfo) }} ({{ formatPrice(item.classInfo.price, item.classInfo.currency) }}) ·
          </template>
          Month: {{ month }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSave">
        <div class="grid grid-cols-3 gap-3">
          <div class="space-y-1.5">
            <Label for="pay-base">{{ t('payments.baseFee') }}</Label>
            <Input id="pay-base" v-model.number="baseAmount" type="number" min="0" step="0.01" :disabled="isWaived" />
          </div>
          <div class="space-y-1.5">
            <Label for="pay-discount">{{ t('payments.discount') }}</Label>
            <Input id="pay-discount" v-model.number="discountAmount" type="number" min="0" step="0.01" :disabled="isWaived" />
          </div>
          <div class="space-y-1.5">
            <Label for="pay-adjust">{{ t('payments.adjustment') }}</Label>
            <Input id="pay-adjust" v-model.number="adjustmentAmount" type="number" step="0.01" :disabled="isWaived" />
          </div>
        </div>

        <label class="flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2.5 text-sm">
          <span class="font-medium">{{ t('students.freeTuition') }}</span>
          <input v-model="isWaived" type="checkbox" class="size-4 rounded border-input accent-primary">
        </label>

        <div v-if="!isWaived" class="grid grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label>Net Tuition ({{ item?.currency || 'USD' }})</Label>
            <div class="flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm font-semibold tabular-nums">
              {{ formatMoney(calculatedFee.netAmount, item?.currency) }}
            </div>
          </div>
          <div class="space-y-1.5">
            <Label for="pay-paid">Paid So Far ({{ item?.currency || 'USD' }})</Label>
            <Input id="pay-paid" v-model.number="paidAmount" type="number" min="0" step="0.01" required />
          </div>
        </div>

        <div v-if="!isWaived" class="space-y-1.5 rounded-lg border bg-muted/30 p-3">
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
              placeholder="e.g. 20"
            />
            <Button type="button" variant="secondary" @click="applyQuickAdd">
              + Add
            </Button>
          </div>
          <div class="flex flex-wrap gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" @click="paidAmount = calculatedFee.netAmount">
              Set Full ({{ formatPrice(calculatedFee.netAmount, item?.currency) }})
            </Button>
            <Button type="button" variant="outline" size="sm" @click="paidAmount = 0">
              Reset to {{ formatPrice(0, item?.currency) }}
            </Button>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label for="pay-method">{{ t('payments.method') }}</Label>
            <Select v-model="paymentMethod">
              <SelectTrigger id="pay-method" class="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="m in enabledMethods" :key="m" :value="m">
                  {{ t(`method.${m}` as any) }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-1.5">
            <Label for="pay-date">{{ t('payments.paymentDate') }}</Label>
            <Input id="pay-date" v-model="paymentDate" type="date" />
          </div>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label for="pay-due">{{ t('payments.dueDate') }}</Label>
            <Input id="pay-due" v-model="dueDate" type="date" />
          </div>
          <div class="space-y-1.5">
            <Label for="pay-ref">{{ t('payments.referenceNo') }}</Label>
            <Input id="pay-ref" v-model="referenceNo" placeholder="Optional TXN / receipt ref" />
          </div>
        </div>

        <div class="space-y-2 rounded-lg border p-3 text-sm">
          <div class="flex items-center justify-between gap-2">
            <div>
              <span class="text-muted-foreground">{{ t('common.status') }}: </span>
              <Badge
                :variant="preview.status === 'paid' || preview.status === 'waived' ? 'default' : preview.status === 'partial' ? 'secondary' : 'destructive'"
                class="capitalize"
              >
                {{ t(`status.${preview.status}` as any) }}
              </Badge>
            </div>
            <div class="font-medium tabular-nums">
              {{ t('payments.remaining') }}: {{ formatMoney(preview.remaining, item?.currency) }}
            </div>
          </div>
          <MotionProgressBar
            :value="preview.paidAmount"
            :max="preview.amount"
            :tone="preview.status === 'paid' || preview.status === 'waived' ? 'emerald' : preview.status === 'partial' ? 'amber' : 'destructive'"
          />
        </div>

        <div class="space-y-1.5">
          <Label for="pay-note">{{ t('common.note') }}</Label>
          <Input id="pay-note" v-model="note" placeholder="e.g. Paid half via KHQR" />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" @click="emit('close')">
            {{ t('common.cancel') }}
          </Button>
          <Button type="submit" :disabled="saving">
            {{ saving ? t('common.saving') : t('common.save') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
