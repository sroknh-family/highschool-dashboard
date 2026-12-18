<script setup lang="ts">
import type { PaymentAlertItemDTO, PaymentItemDTO, PaymentMethod, PaymentStatus, ReceiptDTO } from '#shared/types/domain'
import { resolvePaymentState } from '#shared/schemas/payments'
import { calculateEffectiveTuition, sumClassesTuition } from '#shared/utils/tuition'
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

const { t, displayCurrency } = useLocale()
const { settings } = useSchoolSettings()
const { formatMoney, formatClassLabel, formatPaymentMethod } = useFormatters()

const baseAmount = ref(0)
const discountAmount = ref(0)
const adjustmentAmount = ref(0)
const isWaived = ref(false)
const paidAmount = ref(0)
const addAmount = ref<number | undefined>(undefined)
const showPartialAdd = ref(false)
const showAdvanced = ref(false)
const paymentMethod = ref<PaymentMethod>('cash')
const paymentDate = ref('')
const dueDate = ref('')
const referenceNo = ref('')
const note = ref('')
const saving = ref(false)

const itemCurrency = computed(() => (props.item?.currency || 'USD').toUpperCase())
const showKhrHint = computed(() => displayCurrency.value === 'KHR' && itemCurrency.value === 'USD')
const enrolledClasses = computed(() => {
  if (props.item?.classes && props.item.classes.length > 0)
    return props.item.classes
  return props.item?.classInfo ? [props.item.classInfo] : []
})
const summedEnrolledClasses = computed(() =>
  sumClassesTuition(enrolledClasses.value, {
    fallbackCurrency: itemCurrency.value,
    exchangeRateKhr: settings.value.exchange_rate_khr,
  }),
)
const combinedClassesPrice = computed(() => summedEnrolledClasses.value.total)
const combinedClassesCurrency = computed(() => summedEnrolledClasses.value.currency)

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
  showPartialAdd.value = false
  paymentMethod.value = val.paymentMethod || 'cash'
  paymentDate.value = 'paidAt' in val && val.paidAt ? val.paidAt.slice(0, 10) : new Date().toISOString().slice(0, 10)
  dueDate.value = val.dueDate || ''
  referenceNo.value = val.referenceNo || ''
  note.value = val.note || ''

  const effective = calculateEffectiveTuition({
    classPrice: baseAmount.value,
    discountAmount: discountAmount.value,
    adjustmentAmount: adjustmentAmount.value,
    isFreeTuition: isWaived.value,
  })
  showAdvanced.value = isWaived.value
    || discountAmount.value > 0
    || adjustmentAmount.value !== 0
    || (effective.netAmount === 0 && !val.classInfo)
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
  const targetStatus: PaymentStatus | undefined
    = calculatedFee.value.netAmount === 0 && props.item?.status === 'paid' ? 'paid' : undefined
  return resolvePaymentState(
    calculatedFee.value.netAmount,
    Number(paidAmount.value) || 0,
    targetStatus,
    dueDate.value ? { dueDate: dueDate.value } : undefined,
  )
})

const showClassFeeSync = computed(() => {
  const clsPrice = combinedClassesPrice.value
  return Boolean(enrolledClasses.value.length > 0 && clsPrice > 0 && baseAmount.value !== clsPrice && !isWaived.value)
})

function applyClassFee() {
  if (enrolledClasses.value.length === 0)
    return
  baseAmount.value = combinedClassesPrice.value
}

function applyQuickAdd() {
  const extra = Number(addAmount.value) || 0
  if (extra <= 0)
    return
  paidAmount.value = Number(((Number(paidAmount.value) || 0) + extra).toFixed(2))
  addAmount.value = undefined
  showPartialAdd.value = false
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
          <template v-if="enrolledClasses.length > 0">
            {{ enrolledClasses.map(c => formatClassLabel(c)).join(' + ') }} ({{ formatMoney(combinedClassesPrice, combinedClassesCurrency) }}) ·
          </template>
          Month: {{ month }}
        </DialogDescription>
      </DialogHeader>

      <form class="space-y-4" @submit.prevent="handleSave">
        <div>
          <!-- Top Summary Card -->
          <div class="rounded-xl border bg-muted/30 p-3.5">
            <div class="space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <Badge
                    :variant="preview.status === 'paid' || preview.status === 'waived' ? 'default' : preview.status === 'partial' ? 'secondary' : 'destructive'"
                    class="capitalize"
                  >
                    {{ t(`status.${preview.status}` as any) }}
                  </Badge>
                  <span class="rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                    {{ month }}
                  </span>
                </div>

                <Transition name="fade-swap" mode="out-in">
                  <Button
                    v-if="showClassFeeSync && enrolledClasses.length > 0"
                    key="class-fee-sync"
                    type="button"
                    variant="outline"
                    size="sm"
                    class="motion-pill pressable h-7 px-2.5 text-xs"
                    @click="applyClassFee"
                  >
                    <Icon name="i-lucide-refresh-cw" class="mr-1.5 size-3" />
                    Use class fee ({{ formatMoney(combinedClassesPrice, combinedClassesCurrency) }})
                  </Button>
                </Transition>
              </div>

              <div class="grid grid-cols-3 gap-2 text-center sm:text-left">
                <div class="rounded-lg border bg-background px-3 py-2">
                  <p class="text-[11px] text-muted-foreground">
                    Tuition Fee
                  </p>
                  <p class="text-sm font-semibold tabular-nums">
                    {{ formatMoney(preview.amount, itemCurrency) }}
                  </p>
                </div>
                <div class="rounded-lg border bg-background px-3 py-2">
                  <p class="text-[11px] text-muted-foreground">
                    Paid
                  </p>
                  <p class="text-sm font-semibold text-emerald-600 tabular-nums">
                    {{ formatMoney(preview.paidAmount, itemCurrency) }}
                  </p>
                </div>
                <div class="rounded-lg border bg-background px-3 py-2">
                  <p class="text-[11px] text-muted-foreground">
                    {{ t('payments.remaining') }}
                  </p>
                  <p class="text-sm font-semibold tabular-nums" :class="preview.remaining > 0 ? 'text-destructive' : ''">
                    {{ formatMoney(preview.remaining, itemCurrency) }}
                  </p>
                </div>
              </div>

              <MotionProgressBar
                :value="preview.paidAmount"
                :max="preview.amount"
                :tone="preview.status === 'paid' || preview.status === 'waived' ? 'emerald' : preview.status === 'partial' ? 'amber' : 'destructive'"
              />
            </div>

            <MotionSmoothCollapse
              :open="Boolean(isWaived || discountAmount > 0 || adjustmentAmount !== 0 || dueDate || referenceNo.trim())"
              :inert="!(isWaived || discountAmount > 0 || adjustmentAmount !== 0 || dueDate || referenceNo.trim())"
            >
              <div class="flex flex-wrap gap-1.5 pt-3 text-[11px]">
                <Badge v-if="isWaived" variant="outline">
                  {{ t('students.freeTuition') }}
                </Badge>
                <Badge v-if="discountAmount > 0" variant="outline" class="tabular-nums">
                  {{ t('payments.discount') }}: -{{ formatMoney(discountAmount, itemCurrency) }}
                </Badge>
                <Badge v-if="adjustmentAmount !== 0" variant="outline" class="tabular-nums">
                  {{ t('payments.adjustment') }}: {{ adjustmentAmount > 0 ? '+' : '' }}{{ formatMoney(adjustmentAmount, itemCurrency) }}
                </Badge>
                <Badge v-if="dueDate" variant="outline" class="tabular-nums">
                  {{ t('payments.dueDate') }}: {{ dueDate }}
                </Badge>
                <Badge v-if="referenceNo.trim()" variant="outline" class="font-mono">
                  Ref: {{ referenceNo.trim() }}
                </Badge>
              </div>
            </MotionSmoothCollapse>
          </div>

          <!-- Primary Section: Paid Amount + Quick Actions -->
          <MotionSmoothCollapse :open="!isWaived" :inert="isWaived">
            <div class="pt-4">
              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <Label for="pay-paid">Paid Amount ({{ itemCurrency }})</Label>
                  <span v-if="showKhrHint" class="text-xs text-muted-foreground tabular-nums">
                    ≈ {{ formatMoney(paidAmount, itemCurrency) }}
                  </span>
                </div>
                <Input id="pay-paid" v-model.number="paidAmount" type="number" min="0" step="0.01" :required="!isWaived" :disabled="isWaived" />

                <div class="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    class="motion-pill pressable h-7 px-2.5 text-xs"
                    @click="paidAmount = calculatedFee.netAmount"
                  >
                    Pay Full ({{ formatMoney(calculatedFee.netAmount, itemCurrency) }})
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    class="motion-pill pressable h-7 px-2.5 text-xs"
                    @click="showPartialAdd = !showPartialAdd"
                  >
                    + Add Partial
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="motion-pill pressable h-7 px-2.5 text-xs text-muted-foreground"
                    @click="paidAmount = 0"
                  >
                    Reset
                  </Button>
                </div>
              </div>

              <MotionSmoothCollapse :open="showPartialAdd" :inert="!showPartialAdd">
                <div class="pt-2">
                  <div class="flex items-center gap-2 rounded-lg border bg-muted/20 p-2">
                    <Input
                      id="pay-quick-add"
                      v-model.number="addAmount"
                      type="number"
                      min="0"
                      step="0.01"
                      :placeholder="`Add amount (${itemCurrency})`"
                      class="h-8 text-sm"
                    />
                    <Button type="button" size="sm" class="pressable h-8 shrink-0" @click="applyQuickAdd">
                      + Apply
                    </Button>
                  </div>
                </div>
              </MotionSmoothCollapse>
            </div>
          </MotionSmoothCollapse>
        </div>

        <!-- Primary Section: Payment Method & Date -->
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1.5">
            <Label>{{ t('payments.method') }}</Label>
            <div class="flex flex-wrap gap-1.5">
              <Button
                v-for="m in enabledMethods"
                :key="m"
                type="button"
                size="sm"
                :variant="paymentMethod === m ? 'default' : 'outline'"
                class="motion-pill pressable h-8 px-2.5 text-xs"
                @click="paymentMethod = m"
              >
                {{ formatPaymentMethod(m) }}
              </Button>
            </div>
          </div>

          <div class="space-y-1.5">
            <Label for="pay-date">{{ t('payments.paymentDate') }}</Label>
            <Input id="pay-date" v-model="paymentDate" type="date" />
          </div>
        </div>

        <!-- Primary Section: Note -->
        <div class="space-y-1.5">
          <Label for="pay-note">{{ t('common.note') }}</Label>
          <Input id="pay-note" v-model="note" placeholder="e.g. Paid half via KHQR" />
        </div>

        <!-- Progressive Disclosure: Fee Adjustments & Details -->
        <div class="rounded-lg border">
          <button
            type="button"
            :aria-expanded="showAdvanced"
            class="motion-row flex w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            @click="showAdvanced = !showAdvanced"
          >
            <span>Fee Adjustments &amp; Details</span>
            <Icon
              name="i-lucide-chevron-down"
              class="size-4 transition-transform duration-200"
              :class="showAdvanced ? 'rotate-180' : ''"
            />
          </button>
          <MotionSmoothCollapse :open="showAdvanced" :inert="!showAdvanced">
            <div class="space-y-3 border-t px-3.5 py-3">
              <div class="grid grid-cols-3 gap-3">
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-1">
                    <Label for="pay-base" class="text-xs">{{ t('payments.baseFee') }} ({{ itemCurrency }})</Label>
                  </div>
                  <Input id="pay-base" v-model.number="baseAmount" type="number" min="0" step="0.01" :disabled="isWaived" />
                  <p v-if="showKhrHint" class="text-[11px] text-muted-foreground tabular-nums">
                    ≈ {{ formatMoney(baseAmount, itemCurrency) }}
                  </p>
                </div>
                <div class="space-y-1.5">
                  <Label for="pay-discount" class="text-xs">{{ t('payments.discount') }} ({{ itemCurrency }})</Label>
                  <Input id="pay-discount" v-model.number="discountAmount" type="number" min="0" step="0.01" :disabled="isWaived" />
                  <p v-if="showKhrHint" class="text-[11px] text-muted-foreground tabular-nums">
                    ≈ {{ formatMoney(discountAmount, itemCurrency) }}
                  </p>
                </div>
                <div class="space-y-1.5">
                  <Label for="pay-adjust" class="text-xs">{{ t('payments.adjustment') }} ({{ itemCurrency }})</Label>
                  <Input id="pay-adjust" v-model.number="adjustmentAmount" type="number" step="0.01" :disabled="isWaived" />
                  <p v-if="showKhrHint" class="text-[11px] text-muted-foreground tabular-nums">
                    ≈ {{ formatMoney(adjustmentAmount, itemCurrency) }}
                  </p>
                </div>
              </div>

              <label class="motion-row flex cursor-pointer items-center justify-between rounded-md border bg-muted/20 px-3 py-2 text-sm">
                <span class="font-medium">{{ t('students.freeTuition') }}</span>
                <input v-model="isWaived" type="checkbox" class="size-4 rounded border-input accent-primary">
              </label>

              <div class="grid gap-3 sm:grid-cols-2">
                <div class="space-y-1.5">
                  <Label for="pay-due" class="text-xs">{{ t('payments.dueDate') }}</Label>
                  <Input id="pay-due" v-model="dueDate" type="date" />
                </div>
                <div class="space-y-1.5">
                  <Label for="pay-ref" class="text-xs">{{ t('payments.referenceNo') }}</Label>
                  <Input id="pay-ref" v-model="referenceNo" placeholder="Optional TXN / receipt ref" />
                </div>
              </div>
            </div>
          </MotionSmoothCollapse>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" class="pressable" @click="emit('close')">
            {{ t('common.cancel') }}
          </Button>
          <Button type="submit" class="pressable" :disabled="saving">
            {{ saving ? t('common.saving') : t('common.save') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
