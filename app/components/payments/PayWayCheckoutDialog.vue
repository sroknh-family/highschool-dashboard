<script setup lang="ts">
import type { PayWayCheckoutDTO, PayWayStatusDTO, ReceiptDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

const props = defineProps<{
  open: boolean
  month: string
  remaining: number
  currency: string
  schoolName: string
  isSandbox?: boolean
  initialTranId?: string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'paid': [payload: { receipt: ReceiptDTO | null, receiptId: string | null }]
}>()

const { t } = useLocale()
const { formatMoney } = useFormatters()

const amountMode = ref<'full' | 'custom'>('full')
const customAmountInput = ref('')
const loadingCheckout = ref(false)
const checkingStatus = ref(false)
const errorMessage = ref('')
const checkout = ref<PayWayCheckoutDTO | null>(null)
const statusResult = ref<PayWayStatusDTO | null>(null)
const secondsRemaining = ref(0)

let pollTimer: ReturnType<typeof setInterval> | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null

const isApproved = computed(() => statusResult.value?.status === 'approved')
const isExpired = computed(() =>
  statusResult.value?.status === 'expired'
  || (Boolean(checkout.value) && secondsRemaining.value <= 0 && !isApproved.value),
)
const isTerminalFailure = computed(() =>
  statusResult.value?.status === 'declined' || statusResult.value?.status === 'cancelled',
)

const formattedCountdown = computed(() => {
  const total = Math.max(0, secondsRemaining.value)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
})

function clearTimers() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (countdownTimer) {
    clearInterval(countdownTimer)
    countdownTimer = null
  }
}

function updateCountdown() {
  if (!checkout.value?.expiresAt) {
    secondsRemaining.value = 0
    return
  }
  const diffSec = Math.floor((new Date(checkout.value.expiresAt).getTime() - Date.now()) / 1000)
  secondsRemaining.value = Math.max(0, diffSec)
}

async function verifyStatus(silent = false) {
  const tranId = statusResult.value?.tranId || checkout.value?.tranId || props.initialTranId
  if (!tranId || checkingStatus.value || isApproved.value)
    return

  checkingStatus.value = true
  try {
    const res = await $fetch<PayWayStatusDTO>('/api/student/payway/status', {
      query: { tranId },
    })
    statusResult.value = res
    if (res.status === 'approved') {
      clearTimers()
      toast.success(t('portal.paymentSuccess'))
      emit('paid', { receipt: res.receipt, receiptId: res.receiptId })
    }
    else if (res.status === 'expired' || res.status === 'declined' || res.status === 'cancelled') {
      clearTimers()
    }
    else if (!silent) {
      toast.info(t('portal.waitingPayment'))
    }
  }
  catch (err: any) {
    if (!silent) {
      toast.error(err?.data?.message || 'Unable to verify payment right now.')
    }
  }
  finally {
    checkingStatus.value = false
  }
}

function startPollingAndCountdown() {
  clearTimers()
  updateCountdown()
  countdownTimer = setInterval(updateCountdown, 1000)
  pollTimer = setInterval(() => {
    if (import.meta.client && document.visibilityState === 'hidden')
      return
    if (isApproved.value || isExpired.value || isTerminalFailure.value) {
      clearTimers()
      return
    }
    void verifyStatus(true)
  }, 3000)
}

function handleVisibilityOrFocus() {
  if (!props.open || isApproved.value)
    return
  if (import.meta.client && document.visibilityState === 'visible') {
    void verifyStatus(true)
  }
}

async function generateCheckout(forceNew = false) {
  loadingCheckout.value = true
  errorMessage.value = ''
  statusResult.value = null

  let requestedAmount: number | undefined
  if (amountMode.value === 'custom') {
    const parsed = Number(customAmountInput.value)
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > props.remaining) {
      loadingCheckout.value = false
      errorMessage.value = `Enter an amount between 0.01 and ${formatMoney(props.remaining, props.currency)}.`
      return
    }
    requestedAmount = parsed
  }

  try {
    const res = await $fetch<PayWayCheckoutDTO>('/api/student/payway/checkout', {
      method: 'POST',
      body: {
        month: props.month,
        ...(requestedAmount !== undefined ? { amount: requestedAmount } : {}),
        forceNew,
      },
    })
    checkout.value = res
    startPollingAndCountdown()
  }
  catch (err: any) {
    clearTimers()
    errorMessage.value = err?.data?.message || 'Could not start ABA PayWay payment.'
  }
  finally {
    loadingCheckout.value = false
  }
}

function downloadQrImage() {
  if (!checkout.value?.qrImage)
    return
  const link = document.createElement('a')
  link.href = checkout.value.qrImage
  link.download = `aba-khqr-${checkout.value.tranId}.png`
  link.click()
}

function selectMode(mode: 'full' | 'custom') {
  if (amountMode.value === mode)
    return
  amountMode.value = mode
  if (mode === 'custom' && !customAmountInput.value) {
    customAmountInput.value = String(props.remaining)
  }
  if (mode === 'full') {
    void generateCheckout(true)
  }
}

function handleOpenChange(val: boolean) {
  if (!val) {
    clearTimers()
  }
  emit('update:open', val)
}

watch(() => props.open, (opened) => {
  if (opened) {
    amountMode.value = 'full'
    customAmountInput.value = ''
    errorMessage.value = ''
    if (props.initialTranId) {
      void verifyStatus(true)
    }
    else if (props.remaining > 0) {
      void generateCheckout(false)
    }
  }
  else {
    clearTimers()
  }
})

onMounted(() => {
  if (import.meta.client) {
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    window.addEventListener('focus', handleVisibilityOrFocus)
  }
})

onBeforeUnmount(() => {
  clearTimers()
  if (import.meta.client) {
    document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    window.removeEventListener('focus', handleVisibilityOrFocus)
  }
})
</script>

<template>
  <Dialog :open="open" @update:open="handleOpenChange">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <div class="flex items-center justify-between gap-2 pr-6">
          <DialogTitle>{{ t('portal.payWayTitle') }}</DialogTitle>
          <Badge v-if="isSandbox || checkout?.isSandbox" variant="outline" class="text-[10px] tracking-wide uppercase">
            Sandbox
          </Badge>
        </div>
        <DialogDescription>
          {{ schoolName }} · {{ month }}
        </DialogDescription>
      </DialogHeader>

      <!-- Confirmed State -->
      <div v-if="isApproved && statusResult" class="space-y-4 py-2">
        <div class="flex flex-col items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-center">
          <div class="flex size-11 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
            <Icon name="i-lucide-check-circle-2" class="size-6" />
          </div>
          <p class="text-base font-semibold">
            {{ t('portal.paymentSuccess') }}
          </p>
          <p class="text-sm text-muted-foreground tabular-nums">
            {{ formatMoney(statusResult.invoiceAmount, statusResult.invoiceCurrency) }}
            <template v-if="statusResult.apv">
              · APV {{ statusResult.apv }}
            </template>
          </p>
          <p v-if="statusResult.receiptNumber" class="font-mono text-xs text-primary">
            {{ statusResult.receiptNumber }}
          </p>
        </div>
      </div>

      <!-- Checkout / Pending / Retry State -->
      <div v-else class="space-y-4">
        <!-- Amount mode toggle -->
        <div class="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            class="flex-1"
            :variant="amountMode === 'full' ? 'default' : 'outline'"
            :disabled="loadingCheckout"
            @click="selectMode('full')"
          >
            {{ t('portal.fullBalance') }} ({{ formatMoney(remaining, currency) }})
          </Button>
          <Button
            type="button"
            size="sm"
            class="flex-1"
            :variant="amountMode === 'custom' ? 'default' : 'outline'"
            :disabled="loadingCheckout"
            @click="selectMode('custom')"
          >
            {{ t('portal.partialPayment') }}
          </Button>
        </div>

        <form v-if="amountMode === 'custom'" class="flex gap-2" @submit.prevent="generateCheckout(true)">
          <Input
            v-model="customAmountInput"
            type="number"
            step="any"
            min="0.01"
            :max="remaining"
            :placeholder="`Amount (${currency})`"
            class="flex-1"
          />
          <Button type="submit" size="sm" :disabled="loadingCheckout">
            {{ loadingCheckout ? '...' : t('portal.generateNewQr') }}
          </Button>
        </form>

        <div v-if="loadingCheckout" class="flex flex-col items-center justify-center gap-3 rounded-xl border bg-muted/20 py-14 text-sm text-muted-foreground">
          <Icon name="i-lucide-loader-2" class="size-6 animate-spin text-primary" />
          <span>Generating KHQR code...</span>
        </div>

        <div v-else-if="errorMessage" class="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center text-sm text-destructive">
          <p>{{ errorMessage }}</p>
          <Button type="button" size="sm" variant="outline" @click="generateCheckout(true)">
            {{ t('portal.generateNewQr') }}
          </Button>
        </div>

        <div v-else-if="checkout" class="space-y-4">
          <div class="flex flex-col items-center gap-2.5 rounded-xl border bg-white p-4 text-center text-zinc-900 shadow-xs">
            <img
              v-if="checkout.qrImage"
              :src="checkout.qrImage"
              alt="ABA PayWay KHQR"
              class="h-64 w-64 rounded-lg object-contain"
            >
            <div v-else class="w-full break-all rounded border bg-zinc-50 p-3 font-mono text-[11px] text-zinc-700">
              {{ checkout.qrString }}
            </div>

            <div class="space-y-0.5">
              <p class="text-lg font-bold tracking-tight tabular-nums">
                {{ formatMoney(checkout.chargedAmount, checkout.chargedCurrency) }}
              </p>
              <p v-if="checkout.exchangeRateApplied" class="text-xs text-zinc-500 tabular-nums">
                Settles {{ formatMoney(checkout.invoiceAmount, checkout.invoiceCurrency) }} (1 USD = {{ checkout.exchangeRateApplied.toLocaleString() }} KHR)
              </p>
              <p class="font-mono text-[11px] text-zinc-500">
                {{ checkout.tranId }}
              </p>
            </div>
          </div>

          <div v-if="isExpired" class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-center text-xs text-amber-700 dark:text-amber-300">
            <p class="mb-2">
              {{ t('portal.paymentExpired') }}
            </p>
            <Button type="button" size="sm" variant="outline" @click="generateCheckout(true)">
              {{ t('portal.generateNewQr') }}
            </Button>
          </div>

          <div v-else-if="isTerminalFailure" class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-center text-xs text-destructive">
            <p class="mb-2 capitalize">
              Payment {{ statusResult?.status }}.
            </p>
            <Button type="button" size="sm" variant="outline" @click="generateCheckout(true)">
              {{ t('portal.generateNewQr') }}
            </Button>
          </div>

          <template v-else>
            <div class="flex items-center justify-between text-xs text-muted-foreground">
              <span class="flex items-center gap-1.5">
                <span class="size-2 animate-pulse rounded-full bg-primary" />
                {{ t('portal.waitingPayment') }}
              </span>
              <span class="font-mono tabular-nums">{{ formattedCountdown }}</span>
            </div>

            <div class="grid gap-2 sm:grid-cols-2">
              <Button
                v-if="checkout.abapayDeeplink"
                class="pressable w-full sm:col-span-2"
                as-child
              >
                <a :href="checkout.abapayDeeplink">
                  <Icon name="i-lucide-smartphone" class="mr-2 size-4" />
                  {{ t('portal.openAbaMobile') }}
                </a>
              </Button>
              <Button
                v-if="checkout.qrImage"
                type="button"
                variant="outline"
                @click="downloadQrImage"
              >
                <Icon name="i-lucide-download" class="mr-2 size-4" />
                {{ t('portal.saveQr') }}
              </Button>
              <Button
                type="button"
                variant="secondary"
                :disabled="checkingStatus"
                @click="verifyStatus(false)"
              >
                <Icon :name="checkingStatus ? 'i-lucide-loader-2' : 'i-lucide-refresh-cw'" class="mr-2 size-4" :class="checkingStatus ? 'animate-spin' : ''" />
                {{ t('portal.checkPayment') }}
              </Button>
            </div>
          </template>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" @click="handleOpenChange(false)">
          {{ t('common.close') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
