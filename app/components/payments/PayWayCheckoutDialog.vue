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
const { formatPrice } = useFormatters()

const amountMode = ref<'full' | 'custom'>('full')
const customAmountInput = ref('')
const loadingCheckout = ref(false)
const verifyingReturn = ref(false)
const checkingStatus = ref(false)
const errorMessage = ref('')
const checkout = ref<PayWayCheckoutDTO | null>(null)
const statusResult = ref<PayWayStatusDTO | null>(null)
const secondsRemaining = ref(0)

let sessionSeq = 0
let pollTimer: ReturnType<typeof setInterval> | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null
let autoOpenTimer: ReturnType<typeof setTimeout> | undefined
let lastAutoOpenedTranId: string | null = null
let returnVerifyAttempts = 0

const isKhrInvoice = computed(() =>
  ['KHR', 'RIEL', 'REIL'].includes((props.currency || '').trim().toUpperCase()),
)
const minPartialAmount = computed(() => (isKhrInvoice.value ? 4000 : 1))
const canUseCustomAmount = computed(() => props.remaining > minPartialAmount.value + 0.001)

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
  if (autoOpenTimer) {
    clearTimeout(autoOpenTimer)
    autoOpenTimer = undefined
  }
}

function isMobileDevice() {
  return import.meta.client && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
}

function tryAutoOpenAbaApp(res: PayWayCheckoutDTO) {
  if (
    !isMobileDevice()
    || res.isSandbox
    || res.status !== 'pending'
    || !res.abapayDeeplink
    || lastAutoOpenedTranId === res.tranId
  ) {
    return
  }

  lastAutoOpenedTranId = res.tranId
  if (autoOpenTimer) {
    clearTimeout(autoOpenTimer)
  }

  const deeplink = res.abapayDeeplink
  const tranId = res.tranId
  autoOpenTimer = setTimeout(() => {
    autoOpenTimer = undefined
    if (!props.open || checkout.value?.tranId !== tranId || isApproved.value || isExpired.value || isTerminalFailure.value) {
      return
    }
    window.location.href = deeplink
  }, 150)
}

function updateCountdown() {
  if (!checkout.value?.expiresAt) {
    secondsRemaining.value = 0
    return
  }
  const prev = secondsRemaining.value
  const diffSec = Math.floor((new Date(checkout.value.expiresAt).getTime() - Date.now()) / 1000)
  secondsRemaining.value = Math.max(0, diffSec)
  // Trigger one final server verification right at expiry in case payment landed at the last second
  if (prev > 0 && secondsRemaining.value === 0 && !isApproved.value) {
    void verifyStatus(true)
  }
}

async function verifyStatus(silent = false) {
  const activeTranId = statusResult.value?.tranId || checkout.value?.tranId || props.initialTranId
  if (!activeTranId || checkingStatus.value || isApproved.value)
    return

  const capturedSeq = sessionSeq
  markLocalMutation(['payments', 'students'])
  checkingStatus.value = true
  try {
    const res = await $fetch<PayWayStatusDTO>('/api/student/payway/status', {
      query: { tranId: activeTranId },
    })
    if (capturedSeq !== sessionSeq)
      return

    statusResult.value = res
    if (res.status === 'approved') {
      verifyingReturn.value = false
      clearTimers()
      toast.success(t('portal.paymentSuccess'))
      emit('paid', { receipt: res.receipt, receiptId: res.receiptId })
    }
    else if (res.status === 'expired' || res.status === 'declined' || res.status === 'cancelled') {
      verifyingReturn.value = false
      clearTimers()
    }
    else if (!silent) {
      toast.info(t('portal.waitingPayment'))
    }
  }
  catch (err: any) {
    if (capturedSeq !== sessionSeq)
      return
    if (!silent) {
      toast.error(err?.data?.message || 'Unable to verify payment right now.')
    }
    else if (verifyingReturn.value && !checkout.value) {
      verifyingReturn.value = false
      clearTimers()
      errorMessage.value = err?.data?.message || 'Could not verify that PayWay transaction.'
    }
  }
  finally {
    if (capturedSeq === sessionSeq) {
      checkingStatus.value = false
    }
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

function startReturnVerification() {
  clearTimers()
  verifyingReturn.value = true
  returnVerifyAttempts = 0
  void verifyStatus(true)
  pollTimer = setInterval(() => {
    if (import.meta.client && document.visibilityState === 'hidden')
      return
    if (!verifyingReturn.value || isApproved.value || isExpired.value || isTerminalFailure.value) {
      clearTimers()
      return
    }
    returnVerifyAttempts++
    if (returnVerifyAttempts >= 20) {
      clearTimers()
      verifyingReturn.value = false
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
  const capturedSeq = ++sessionSeq
  loadingCheckout.value = true
  verifyingReturn.value = false
  errorMessage.value = ''
  statusResult.value = null

  let requestedAmount: number | undefined
  if (amountMode.value === 'custom') {
    const parsed = Number(customAmountInput.value)
    if (
      !Number.isFinite(parsed)
      || parsed <= 0
      || parsed > props.remaining + 0.001
      || (parsed < minPartialAmount.value && Math.abs(parsed - props.remaining) > 0.001)
    ) {
      loadingCheckout.value = false
      errorMessage.value = `Enter an amount between ${formatPrice(minPartialAmount.value, props.currency)} and ${formatPrice(props.remaining, props.currency)}.`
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
    if (capturedSeq !== sessionSeq)
      return

    checkout.value = res
    if (res.status === 'approved') {
      clearTimers()
      statusResult.value = {
        tranId: res.tranId,
        status: 'approved',
        apv: res.apv ?? null,
        bankRef: null,
        paidAt: new Date().toISOString(),
        expiresAt: res.expiresAt,
        invoiceAmount: res.invoiceAmount,
        invoiceCurrency: res.invoiceCurrency,
        chargedAmount: res.chargedAmount,
        chargedCurrency: res.chargedCurrency,
        receiptId: res.receiptId ?? null,
        receiptNumber: res.receiptNumber ?? null,
        receipt: res.receipt ?? null,
      }
      toast.success(t('portal.paymentSuccess'))
      emit('paid', { receipt: res.receipt ?? null, receiptId: res.receiptId ?? null })
      return
    }

    startPollingAndCountdown()
    tryAutoOpenAbaApp(res)
  }
  catch (err: any) {
    if (capturedSeq !== sessionSeq)
      return
    clearTimers()
    errorMessage.value = err?.data?.message || 'Could not start ABA PayWay payment.'
  }
  finally {
    if (capturedSeq === sessionSeq) {
      loadingCheckout.value = false
    }
  }
}

function dataUrlToPngBlob(dataUrl: string): Blob | null {
  const match = dataUrl.match(/^data:image\/([a-z0-9+.-]+);base64,(.+)$/i)
  if (!match?.[2])
    return null
  const binary = atob(match[2])
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: 'image/png' })
}

async function downloadQrImage() {
  if (!checkout.value?.qrImage || !import.meta.client)
    return

  const filename = `aba-khqr-${checkout.value.tranId}.png`
  const blob = dataUrlToPngBlob(checkout.value.qrImage)

  if (blob && typeof navigator !== 'undefined' && typeof File !== 'undefined' && navigator.share) {
    const file = new File([blob], filename, { type: 'image/png' })
    const sharePayload = { files: [file], title: 'ABA PayWay KHQR' }
    if (!navigator.canShare || navigator.canShare(sharePayload)) {
      try {
        await navigator.share(sharePayload)
        return
      }
      catch (err: any) {
        if (err?.name === 'AbortError')
          return
      }
    }
  }

  if (blob) {
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    return
  }

  const link = document.createElement('a')
  link.href = checkout.value.qrImage
  link.download = filename
  link.click()
}

function selectMode(mode: 'full' | 'custom') {
  if (amountMode.value === mode)
    return
  sessionSeq++
  clearTimers()
  amountMode.value = mode
  errorMessage.value = ''
  statusResult.value = null

  if (mode === 'custom') {
    checkout.value = null
    if (!customAmountInput.value) {
      customAmountInput.value = String(props.remaining)
    }
    return
  }

  void generateCheckout(true)
}

function handleOpenChange(val: boolean) {
  if (!val) {
    sessionSeq++
    clearTimers()
    lastAutoOpenedTranId = null
  }
  emit('update:open', val)
}

watch(() => props.open, (opened) => {
  if (!import.meta.client)
    return

  if (opened) {
    sessionSeq++
    amountMode.value = 'full'
    customAmountInput.value = ''
    errorMessage.value = ''
    checkout.value = null
    statusResult.value = null
    verifyingReturn.value = false

    if (props.initialTranId) {
      startReturnVerification()
    }
    else if (props.remaining > 0) {
      void generateCheckout(false)
    }
  }
  else {
    sessionSeq++
    clearTimers()
    lastAutoOpenedTranId = null
    verifyingReturn.value = false
  }
}, { immediate: true })

onMounted(() => {
  if (import.meta.client) {
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    window.addEventListener('focus', handleVisibilityOrFocus)
  }
})

onBeforeUnmount(() => {
  sessionSeq++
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

      <Transition name="fade-swap" mode="out-in">
        <!-- Confirmed State -->
        <div v-if="isApproved && statusResult" key="state-approved" class="space-y-4 py-2">
          <div class="flex flex-col items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-center">
            <div class="motion-reveal-scale flex size-11 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
              <Icon name="i-lucide-check-circle-2" class="size-6" />
            </div>
            <p class="text-base font-semibold">
              {{ t('portal.paymentSuccess') }}
            </p>
            <p class="text-sm text-muted-foreground tabular-nums">
              {{ formatPrice(statusResult.invoiceAmount, statusResult.invoiceCurrency) }}
              <template v-if="statusResult.apv">
                · APV {{ statusResult.apv }}
              </template>
            </p>
            <p v-if="statusResult.receiptNumber" class="font-mono text-xs text-primary">
              {{ statusResult.receiptNumber }}
            </p>
          </div>
        </div>

        <!-- Return URL Verification State (when returning from ABA Mobile without checkout QR in memory) -->
        <div v-else-if="verifyingReturn && !checkout" key="state-verifying" class="space-y-4 py-2">
          <div class="flex flex-col items-center justify-center gap-3 rounded-xl border bg-muted/20 p-6 text-center">
            <Icon name="i-lucide-loader-2" class="size-7 animate-spin text-primary" />
            <div class="space-y-1">
              <p class="text-sm font-medium">
                {{ t('portal.waitingPayment') }}
              </p>
              <p v-if="initialTranId" class="font-mono text-xs text-muted-foreground">
                {{ initialTranId }}
              </p>
            </div>
            <div class="flex flex-wrap justify-center gap-2 pt-1">
              <Button type="button" size="sm" variant="secondary" class="pressable" :disabled="checkingStatus" @click="verifyStatus(false)">
                {{ t('portal.checkPayment') }}
              </Button>
              <Button v-if="remaining > 0" type="button" size="sm" variant="outline" class="pressable" @click="generateCheckout(true)">
                {{ t('portal.generateNewQr') }}
              </Button>
            </div>
          </div>
        </div>

        <!-- Checkout / Pending / Retry State -->
        <div v-else key="state-checkout" class="space-y-4">
          <!-- Amount mode toggle -->
          <div v-if="canUseCustomAmount">
            <div class="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                class="motion-pill pressable flex-1"
                :variant="amountMode === 'full' ? 'default' : 'outline'"
                :disabled="loadingCheckout"
                @click="selectMode('full')"
              >
                {{ t('portal.fullBalance') }} ({{ formatPrice(remaining, currency) }})
              </Button>
              <Button
                type="button"
                size="sm"
                class="motion-pill pressable flex-1"
                :variant="amountMode === 'custom' ? 'default' : 'outline'"
                :disabled="loadingCheckout"
                @click="selectMode('custom')"
              >
                {{ t('portal.partialPayment') }}
              </Button>
            </div>

            <MotionSmoothCollapse
              :open="canUseCustomAmount && amountMode === 'custom'"
              :inert="!(canUseCustomAmount && amountMode === 'custom')"
            >
              <form class="space-y-1.5 pt-3" @submit.prevent="generateCheckout(true)">
                <div class="flex gap-2">
                  <Input
                    v-model="customAmountInput"
                    type="number"
                    :step="isKhrInvoice ? 100 : '0.01'"
                    :min="minPartialAmount"
                    :max="remaining"
                    :placeholder="`Amount (${currency})`"
                    class="flex-1"
                  />
                  <Button type="submit" size="sm" class="pressable" :disabled="loadingCheckout">
                    {{ loadingCheckout ? '...' : t('portal.generateNewQr') }}
                  </Button>
                </div>
                <p class="text-[11px] text-muted-foreground tabular-nums">
                  Min: {{ formatPrice(minPartialAmount, currency) }} · Max: {{ formatPrice(remaining, currency) }}
                </p>
              </form>
            </MotionSmoothCollapse>
          </div>

          <Transition name="fade-swap" mode="out-in">
            <div v-if="loadingCheckout" key="inner-loading" class="flex flex-col items-center justify-center gap-3 rounded-xl border bg-muted/20 py-14 text-sm text-muted-foreground">
              <Icon name="i-lucide-loader-2" class="size-6 animate-spin text-primary" />
              <span>Generating KHQR code...</span>
            </div>

            <div v-else-if="errorMessage" key="inner-error" class="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center text-sm text-destructive">
              <p>{{ errorMessage }}</p>
              <Button v-if="remaining > 0" type="button" size="sm" variant="outline" class="pressable" @click="generateCheckout(true)">
                {{ t('portal.generateNewQr') }}
              </Button>
            </div>

            <div v-else-if="checkout" :key="`inner-qr-${checkout.tranId}`" class="space-y-4">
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
                    {{ formatPrice(checkout.chargedAmount, checkout.chargedCurrency) }}
                  </p>
                  <p v-if="checkout.exchangeRateApplied" class="text-xs text-zinc-500 tabular-nums">
                    Settles {{ formatPrice(checkout.invoiceAmount, checkout.invoiceCurrency) }} (1 USD = {{ checkout.exchangeRateApplied.toLocaleString() }} KHR)
                  </p>
                  <p class="font-mono text-[11px] text-zinc-500">
                    {{ checkout.tranId }}
                  </p>
                </div>
              </div>

              <Transition name="fade-swap" mode="out-in">
                <div v-if="isExpired" key="qr-expired" class="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-center text-xs text-amber-700 dark:text-amber-300">
                  <p class="mb-2">
                    {{ t('portal.paymentExpired') }}
                  </p>
                  <div class="flex flex-wrap justify-center gap-2">
                    <Button type="button" size="sm" variant="secondary" class="pressable" :disabled="checkingStatus" @click="verifyStatus(false)">
                      {{ t('portal.checkPayment') }}
                    </Button>
                    <Button type="button" size="sm" variant="outline" class="pressable" @click="generateCheckout(true)">
                      {{ t('portal.generateNewQr') }}
                    </Button>
                  </div>
                </div>

                <div v-else-if="isTerminalFailure" key="qr-failed" class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-center text-xs text-destructive">
                  <p class="mb-2 capitalize">
                    Payment {{ statusResult?.status }}.
                  </p>
                  <Button type="button" size="sm" variant="outline" class="pressable" @click="generateCheckout(true)">
                    {{ t('portal.generateNewQr') }}
                  </Button>
                </div>

                <div v-else key="qr-active" class="space-y-4">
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
                      class="pressable"
                      @click="downloadQrImage"
                    >
                      <Icon name="i-lucide-download" class="mr-2 size-4" />
                      {{ t('portal.saveQr') }}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      class="pressable"
                      :disabled="checkingStatus"
                      @click="verifyStatus(false)"
                    >
                      <Icon :name="checkingStatus ? 'i-lucide-loader-2' : 'i-lucide-refresh-cw'" class="mr-2 size-4" :class="checkingStatus ? 'animate-spin' : ''" />
                      {{ t('portal.checkPayment') }}
                    </Button>
                  </div>

                  <div
                    v-if="checkout.isSandbox"
                    class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-800 dark:text-amber-300"
                  >
                    Sandbox mode active: the consumer ABA Mobile app cannot open or scan Sandbox QRs (it will show "Unknown"). Switch to Live PayWay credentials and endpoint URL for real payments; mobile auto-open also triggers automatically in Live mode.
                  </div>
                </div>
              </Transition>
            </div>

            <div v-else-if="statusResult && (isExpired || isTerminalFailure)" key="inner-status-failed" class="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-center text-sm">
              <p class="text-xs">
                {{ isExpired ? t('portal.paymentExpired') : `Payment ${statusResult.status}.` }}
              </p>
              <Button v-if="remaining > 0" type="button" size="sm" variant="outline" class="pressable" @click="generateCheckout(true)">
                {{ t('portal.generateNewQr') }}
              </Button>
            </div>

            <div v-else key="inner-idle" />
          </Transition>
        </div>
      </Transition>

      <DialogFooter>
        <Button type="button" variant="outline" class="pressable" @click="handleOpenChange(false)">
          {{ t('common.close') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
