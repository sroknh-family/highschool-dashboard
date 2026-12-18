<script setup lang="ts">
import type {
  PayWayCardCheckoutDTO,
  PayWayCheckoutDTO,
  PayWayStatusDTO,
  PayWayVerifyResultDTO,
  ReceiptDTO,
} from '#shared/types/domain'
import { toast } from 'vue-sonner'

const props = defineProps<{
  open: boolean
  month: string
  classId?: string | null
  remaining: number
  currency: string
  schoolName: string
  isSandbox?: boolean
  initialTranId?: string | null
  initialMethod?: 'card' | 'khqr'
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'paid': [payload: { receipt: ReceiptDTO | null, receiptId: string | null }]
}>()

const { t } = useLocale()
const { formatPrice } = useFormatters()

const payMethod = ref<'card' | 'khqr'>('card')
const amountMode = ref<'full' | 'custom'>('full')
const customAmountInput = ref('')
const loadingCheckout = ref(false)
const verifyingReturn = ref(false)
const checkingStatus = ref(false)
const checkingAfterPopup = ref(false)
const errorMessage = ref('')
const checkout = ref<PayWayCheckoutDTO | null>(null)
const cardCheckout = ref<PayWayCardCheckoutDTO | null>(null)
const statusResult = ref<PayWayStatusDTO | null>(null)
const cardVerifyResult = ref<PayWayVerifyResultDTO | null>(null)
const secondsRemaining = ref(0)

let sessionSeq = 0
let pollTimer: ReturnType<typeof setInterval> | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null
let popupWatchTimer: ReturnType<typeof setInterval> | null = null
let autoOpenTimer: ReturnType<typeof setTimeout> | undefined
let popupWindow: Window | null = null
let lastAutoOpenedTranId: string | null = null
let returnVerifyAttempts = 0

const isKhrInvoice = computed(() =>
  ['KHR', 'RIEL', 'REIL'].includes((props.currency || '').trim().toUpperCase()),
)
const minPartialAmount = computed(() =>
  payMethod.value === 'card' ? 1 : (isKhrInvoice.value ? 4000 : 1),
)
const canUseCustomAmount = computed(() => props.remaining > minPartialAmount.value + 0.001)

const showSandboxBadge = computed(() =>
  Boolean(props.isSandbox || cardCheckout.value?.isSandbox || checkout.value?.isSandbox),
)

const activeStatus = computed(() =>
  cardVerifyResult.value?.status ?? statusResult.value?.status ?? null,
)
const isApproved = computed(() => activeStatus.value === 'approved')
const isExpired = computed(() =>
  activeStatus.value === 'expired'
  || (Boolean(checkout.value || cardCheckout.value) && secondsRemaining.value <= 0 && !isApproved.value),
)
const isTerminalFailure = computed(() =>
  activeStatus.value === 'declined' || activeStatus.value === 'cancelled' || activeStatus.value === 'failed',
)

const confirmedAmountText = computed(() => {
  if (cardVerifyResult.value)
    return formatPrice(cardVerifyResult.value.amount, cardVerifyResult.value.currency || 'USD')
  if (statusResult.value)
    return formatPrice(statusResult.value.invoiceAmount, statusResult.value.invoiceCurrency)
  return formatPrice(props.remaining, props.currency)
})

const confirmedMeta = computed(() => ({
  apv: cardVerifyResult.value?.apv ?? statusResult.value?.apv ?? null,
  payerMasked: cardVerifyResult.value?.payerMasked ?? statusResult.value?.payerMasked ?? null,
  receiptNumber: cardVerifyResult.value?.receiptNumber ?? statusResult.value?.receiptNumber ?? null,
}))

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
  if (popupWatchTimer) {
    clearInterval(popupWatchTimer)
    popupWatchTimer = null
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
  const expiresAt = cardCheckout.value?.expiresAt ?? checkout.value?.expiresAt
  if (!expiresAt) {
    secondsRemaining.value = 0
    return
  }
  const prev = secondsRemaining.value
  const diffSec = Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)
  secondsRemaining.value = Math.max(0, diffSec)
  if (prev > 0 && secondsRemaining.value === 0 && !isApproved.value) {
    void verifyStatus(true)
  }
}

function parseValidatedCustomAmount(): number | undefined | null {
  if (amountMode.value !== 'custom')
    return undefined

  const parsed = Number(customAmountInput.value)
  if (
    !Number.isFinite(parsed)
    || parsed <= 0
    || parsed > props.remaining + 0.001
    || (parsed < minPartialAmount.value && Math.abs(parsed - props.remaining) > 0.001)
  ) {
    errorMessage.value = `Enter an amount between ${formatPrice(minPartialAmount.value, 'USD')} and ${formatPrice(props.remaining, 'USD')}.`
    return null
  }
  return parsed
}

async function verifyCardPayment(silent = false) {
  const activePaymentId = cardCheckout.value?.paymentId
  const activeTranId = cardCheckout.value?.tranId || props.initialTranId
  if ((!activePaymentId && !activeTranId) || checkingStatus.value || isApproved.value)
    return

  const capturedSeq = sessionSeq
  markLocalMutation(['payments', 'students'])
  checkingStatus.value = true
  try {
    const res = await $fetch<PayWayVerifyResultDTO>('/api/payments/verify', {
      method: 'POST',
      body: activePaymentId ? { paymentId: activePaymentId } : { tranId: activeTranId },
    })
    if (capturedSeq !== sessionSeq)
      return

    cardVerifyResult.value = res
    if (res.status === 'approved') {
      verifyingReturn.value = false
      checkingAfterPopup.value = false
      clearTimers()
      toast.success(t('portal.paymentSuccess'))
      emit('paid', { receipt: res.receipt, receiptId: res.receiptId })
    }
    else if (res.status === 'declined' || res.status === 'cancelled' || res.status === 'expired' || res.status === 'failed') {
      verifyingReturn.value = false
      checkingAfterPopup.value = false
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
    else if (verifyingReturn.value && !cardCheckout.value && !checkout.value) {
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

async function verifyKhqrPayment(silent = false) {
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

async function verifyStatus(silent = false) {
  if (cardCheckout.value || (payMethod.value === 'card' && props.initialTranId && !checkout.value)) {
    await verifyCardPayment(silent)
    return
  }
  await verifyKhqrPayment(silent)
}

function submitCardFormToPopup(data: PayWayCardCheckoutDTO): boolean {
  if (!import.meta.client)
    return false

  const targetName = `payway_card_${data.tranId}`
  const width = 520
  const height = 720
  const left = Math.max(0, Math.round((window.screen.width - width) / 2))
  const top = Math.max(0, Math.round((window.screen.height - height) / 2))
  const win = window.open(
    'about:blank',
    targetName,
    `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
  )

  if (!win) {
    return false
  }

  popupWindow = win
  const form = document.createElement('form')
  form.method = 'POST'
  form.enctype = 'multipart/form-data'
  form.action = data.purchaseUrl
  form.target = targetName
  form.style.display = 'none'

  for (const [key, value] of Object.entries(data.fields)) {
    const input = document.createElement('input')
    input.type = 'hidden'
    input.name = key
    input.value = value
    form.appendChild(input)
  }

  document.body.appendChild(form)
  form.submit()
  form.remove()
  return true
}

function startCardPopupTracking() {
  clearTimers()
  updateCountdown()
  countdownTimer = setInterval(updateCountdown, 1000)

  popupWatchTimer = setInterval(() => {
    if (popupWindow && popupWindow.closed) {
      popupWindow = null
      checkingAfterPopup.value = true
      if (popupWatchTimer) {
        clearInterval(popupWatchTimer)
        popupWatchTimer = null
      }
      void verifyCardPayment(true)
    }
  }, 500)

  pollTimer = setInterval(() => {
    if (import.meta.client && document.visibilityState === 'hidden')
      return
    if (isApproved.value || isExpired.value || isTerminalFailure.value) {
      clearTimers()
      return
    }
    void verifyCardPayment(true)
  }, 3000)
}

async function startCardPayment() {
  const validatedAmount = parseValidatedCustomAmount()
  if (validatedAmount === null)
    return

  const capturedSeq = ++sessionSeq
  loadingCheckout.value = true
  verifyingReturn.value = false
  checkingAfterPopup.value = false
  errorMessage.value = ''
  cardVerifyResult.value = null
  statusResult.value = null

  try {
    const res = await $fetch<PayWayCardCheckoutDTO>('/api/payments/create', {
      method: 'POST',
      body: {
        billingMonth: props.month,
        ...(props.classId ? { classId: props.classId } : {}),
        ...(validatedAmount !== undefined ? { amount: validatedAmount } : {}),
      },
    })
    if (capturedSeq !== sessionSeq)
      return

    cardCheckout.value = res
    const opened = submitCardFormToPopup(res)
    if (!opened) {
      errorMessage.value = t('portal.popupBlocked')
      return
    }

    startCardPopupTracking()
    toast.info(t('portal.cardCheckoutOpened'))
  }
  catch (err: any) {
    if (capturedSeq !== sessionSeq)
      return
    clearTimers()
    errorMessage.value = err?.data?.message || 'Could not start ABA PayWay card checkout.'
  }
  finally {
    if (capturedSeq === sessionSeq) {
      loadingCheckout.value = false
    }
  }
}

function reopenCardPopup() {
  if (!cardCheckout.value)
    return
  errorMessage.value = ''
  checkingAfterPopup.value = false
  const opened = submitCardFormToPopup(cardCheckout.value)
  if (!opened) {
    errorMessage.value = t('portal.popupBlocked')
    return
  }
  startCardPopupTracking()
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
    if (cardCheckout.value || checkout.value || verifyingReturn.value) {
      void verifyStatus(true)
    }
  }
}

async function generateKhqrCheckout(forceNew = false) {
  const validatedAmount = parseValidatedCustomAmount()
  if (validatedAmount === null)
    return

  const capturedSeq = ++sessionSeq
  loadingCheckout.value = true
  verifyingReturn.value = false
  errorMessage.value = ''
  statusResult.value = null
  cardVerifyResult.value = null

  try {
    const res = await $fetch<PayWayCheckoutDTO>('/api/student/payway/checkout', {
      method: 'POST',
      body: {
        month: props.month,
        ...(validatedAmount !== undefined ? { amount: validatedAmount } : {}),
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

function switchPayMethod(method: 'card' | 'khqr') {
  if (payMethod.value === method)
    return
  sessionSeq++
  clearTimers()
  payMethod.value = method
  errorMessage.value = ''
  statusResult.value = null
  cardVerifyResult.value = null
  checkingAfterPopup.value = false

  if (method === 'khqr' && amountMode.value === 'full' && !checkout.value && props.remaining > 0) {
    void generateKhqrCheckout(false)
  }
}

function selectMode(mode: 'full' | 'custom') {
  if (amountMode.value === mode)
    return
  sessionSeq++
  clearTimers()
  amountMode.value = mode
  errorMessage.value = ''
  statusResult.value = null
  cardVerifyResult.value = null
  checkingAfterPopup.value = false
  cardCheckout.value = null

  if (mode === 'custom') {
    checkout.value = null
    if (!customAmountInput.value) {
      customAmountInput.value = String(props.remaining)
    }
    return
  }

  if (payMethod.value === 'khqr') {
    void generateKhqrCheckout(true)
  }
}

function handleOpenChange(val: boolean) {
  if (!val) {
    sessionSeq++
    clearTimers()
    lastAutoOpenedTranId = null
    popupWindow = null
  }
  emit('update:open', val)
}

watch(() => props.open, (opened) => {
  if (!import.meta.client)
    return

  if (opened) {
    sessionSeq++
    payMethod.value = props.initialMethod ?? 'card'
    amountMode.value = 'full'
    customAmountInput.value = ''
    errorMessage.value = ''
    checkout.value = null
    cardCheckout.value = null
    statusResult.value = null
    cardVerifyResult.value = null
    verifyingReturn.value = false
    checkingAfterPopup.value = false

    if (props.initialTranId) {
      startReturnVerification()
    }
    else if (payMethod.value === 'khqr' && props.remaining > 0) {
      void generateKhqrCheckout(false)
    }
  }
  else {
    sessionSeq++
    clearTimers()
    lastAutoOpenedTranId = null
    verifyingReturn.value = false
    checkingAfterPopup.value = false
    popupWindow = null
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
          <Badge v-if="showSandboxBadge" variant="outline" class="border-amber-500/40 bg-amber-500/10 text-[10px] tracking-wider text-amber-700 uppercase dark:text-amber-300">
            {{ t('portal.sandboxBadge') }}
          </Badge>
        </div>
        <DialogDescription>
          {{ schoolName }} · {{ month }}
        </DialogDescription>
      </DialogHeader>

      <Transition name="fade-swap" mode="out-in">
        <!-- Confirmed State -->
        <div v-if="isApproved" key="state-approved" class="space-y-4 py-2">
          <div class="flex flex-col items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-center">
            <div class="motion-reveal-scale flex size-11 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
              <Icon name="i-lucide-check-circle-2" class="size-6" />
            </div>
            <p class="text-base font-semibold">
              {{ t('portal.paymentSuccess') }}
            </p>
            <p class="text-sm text-muted-foreground tabular-nums">
              {{ confirmedAmountText }}
              <template v-if="confirmedMeta.payerMasked">
                · {{ confirmedMeta.payerMasked }}
              </template>
              <template v-if="confirmedMeta.apv">
                · APV {{ confirmedMeta.apv }}
              </template>
            </p>
            <p v-if="confirmedMeta.receiptNumber" class="font-mono text-xs text-primary">
              {{ confirmedMeta.receiptNumber }}
            </p>
          </div>
        </div>

        <!-- Return URL Verification State -->
        <div v-else-if="verifyingReturn && !checkout && !cardCheckout" key="state-verifying" class="space-y-4 py-2">
          <div class="flex flex-col items-center justify-center gap-3 rounded-xl border bg-muted/20 p-6 text-center">
            <Icon name="i-lucide-loader-2" class="size-7 animate-spin text-primary" />
            <div class="space-y-1">
              <p class="text-sm font-medium">
                {{ t('portal.checkingPayment') }}
              </p>
              <p v-if="initialTranId" class="font-mono text-xs text-muted-foreground">
                {{ initialTranId }}
              </p>
            </div>
            <div class="flex flex-wrap justify-center gap-2 pt-1">
              <Button type="button" size="sm" variant="secondary" class="pressable" :disabled="checkingStatus" @click="verifyStatus(false)">
                {{ t('portal.checkPayment') }}
              </Button>
            </div>
          </div>
        </div>

        <!-- Checkout State -->
        <div v-else key="state-checkout" class="space-y-4">
          <!-- Method Tabs (Card first, KHQR Sandbox-only second) -->
          <div class="grid grid-cols-2 gap-2 rounded-xl border bg-muted/30 p-1">
            <Button
              type="button"
              size="sm"
              class="motion-pill pressable h-9"
              :variant="payMethod === 'card' ? 'default' : 'ghost'"
              :disabled="loadingCheckout"
              @click="switchPayMethod('card')"
            >
              <Icon name="i-lucide-credit-card" class="mr-1.5 size-4" />
              {{ t('portal.payByCard') }}
            </Button>
            <Button
              type="button"
              size="sm"
              class="motion-pill pressable h-9"
              :variant="payMethod === 'khqr' ? 'default' : 'ghost'"
              :disabled="loadingCheckout"
              @click="switchPayMethod('khqr')"
            >
              <Icon name="i-lucide-qr-code" class="mr-1.5 size-4" />
              {{ showSandboxBadge ? t('portal.payKhqrSandbox') : t('method.khqr') }}
            </Button>
          </div>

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
              <div class="space-y-1.5 pt-3">
                <div class="flex gap-2">
                  <Input
                    v-model="customAmountInput"
                    type="number"
                    :step="payMethod === 'card' || !isKhrInvoice ? '0.01' : 100"
                    :min="minPartialAmount"
                    :max="remaining"
                    placeholder="Amount (USD)"
                    class="flex-1"
                  />
                  <Button
                    v-if="payMethod === 'khqr'"
                    type="button"
                    size="sm"
                    class="pressable"
                    :disabled="loadingCheckout"
                    @click="generateKhqrCheckout(true)"
                  >
                    {{ loadingCheckout ? '...' : t('portal.generateNewQr') }}
                  </Button>
                </div>
                <p class="text-[11px] text-muted-foreground tabular-nums">
                  Min: {{ formatPrice(minPartialAmount, payMethod === 'card' ? 'USD' : currency) }} · Max: {{ formatPrice(remaining, payMethod === 'card' ? 'USD' : currency) }}
                </p>
              </div>
            </MotionSmoothCollapse>
          </div>

          <Transition name="fade-swap" mode="out-in">
            <!-- CARD CHECKOUT TAB -->
            <div v-if="payMethod === 'card'" key="tab-card" class="space-y-3">
              <div v-if="cardCheckout" class="space-y-3 rounded-xl border bg-muted/20 p-4">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <p class="text-xs text-muted-foreground">
                      {{ t('payments.amountPaid') }}
                    </p>
                    <p class="text-xl font-bold tracking-tight tabular-nums">
                      {{ formatPrice(cardCheckout.amount, cardCheckout.currency) }}
                    </p>
                  </div>
                  <div class="text-right">
                    <p class="font-mono text-[11px] text-muted-foreground">
                      {{ cardCheckout.tranId }}
                    </p>
                    <p class="font-mono text-xs text-muted-foreground tabular-nums">
                      {{ formattedCountdown }}
                    </p>
                  </div>
                </div>

                <div
                  v-if="isTerminalFailure"
                  class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-center text-xs text-destructive"
                >
                  <p class="mb-2 font-medium capitalize">
                    Payment {{ activeStatus }}.
                  </p>
                  <Button type="button" size="sm" variant="outline" class="pressable" :disabled="loadingCheckout" @click="startCardPayment">
                    Try Another Card
                  </Button>
                </div>

                <div v-else class="space-y-3">
                  <div class="flex items-center gap-2 text-xs text-muted-foreground">
                    <Icon
                      :name="checkingStatus || checkingAfterPopup ? 'i-lucide-loader-2' : 'i-lucide-clock'"
                      class="size-4 text-primary"
                      :class="(checkingStatus || checkingAfterPopup) ? 'animate-spin' : ''"
                    />
                    <span>
                      {{ checkingAfterPopup || checkingStatus ? t('portal.checkingPayment') : t('portal.waitingPayment') }}
                    </span>
                  </div>

                  <div class="grid gap-2 sm:grid-cols-2">
                    <Button
                      type="button"
                      class="pressable"
                      :disabled="loadingCheckout"
                      @click="reopenCardPopup"
                    >
                      <Icon name="i-lucide-external-link" class="mr-1.5 size-4" />
                      {{ t('portal.openCardCheckout') }}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      class="pressable"
                      :disabled="checkingStatus"
                      @click="verifyCardPayment(false)"
                    >
                      <Icon :name="checkingStatus ? 'i-lucide-loader-2' : 'i-lucide-shield-check'" class="mr-1.5 size-4" :class="checkingStatus ? 'animate-spin' : ''" />
                      {{ t('portal.checkPayment') }}
                    </Button>
                  </div>
                </div>
              </div>

              <div v-else class="space-y-3 rounded-xl border bg-muted/20 p-4 text-center">
                <div class="mx-auto flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Icon name="i-lucide-credit-card" class="size-5" />
                </div>
                <div class="space-y-1">
                  <p class="text-sm font-semibold">
                    Visa / Mastercard (USD)
                  </p>
                  <p class="text-xs text-muted-foreground">
                    Opens secure ABA PayWay popup window.
                  </p>
                </div>
                <Button
                  type="button"
                  class="pressable w-full"
                  :disabled="loadingCheckout || remaining <= 0"
                  @click="startCardPayment"
                >
                  <Icon :name="loadingCheckout ? 'i-lucide-loader-2' : 'i-lucide-credit-card'" class="mr-2 size-4" :class="loadingCheckout ? 'animate-spin' : ''" />
                  {{ loadingCheckout ? t('portal.checkingPayment') : `${t('portal.payByCard')} · ${formatPrice(amountMode === 'custom' && Number(customAmountInput) > 0 ? Number(customAmountInput) : remaining, 'USD')}` }}
                </Button>
              </div>

              <div v-if="errorMessage" class="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-center text-xs text-destructive">
                {{ errorMessage }}
              </div>

              <div
                v-if="showSandboxBadge"
                class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300"
              >
                <p class="font-semibold">
                  Sandbox Test Cards
                </p>
                <p class="font-mono">
                  Success: 4286 0900 0000 0206 · 04/30 · CVV 777
                </p>
                <p class="font-mono">
                  Declined: 4156 8399 3770 6777 · 01/30 · CVV 993
                </p>
              </div>
            </div>

            <!-- KHQR TAB (Sandbox-only notice preserved) -->
            <div v-else key="tab-khqr" class="space-y-3">
              <Transition name="fade-swap" mode="out-in">
                <div v-if="loadingCheckout" key="inner-loading" class="flex flex-col items-center justify-center gap-3 rounded-xl border bg-muted/20 py-14 text-sm text-muted-foreground">
                  <Icon name="i-lucide-loader-2" class="size-6 animate-spin text-primary" />
                  <span>Generating KHQR code...</span>
                </div>

                <div v-else-if="errorMessage" key="inner-error" class="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-center text-sm text-destructive">
                  <p>{{ errorMessage }}</p>
                  <Button v-if="remaining > 0" type="button" size="sm" variant="outline" class="pressable" @click="generateKhqrCheckout(true)">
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
                        <Button type="button" size="sm" variant="secondary" class="pressable" :disabled="checkingStatus" @click="verifyKhqrPayment(false)">
                          {{ t('portal.checkPayment') }}
                        </Button>
                        <Button type="button" size="sm" variant="outline" class="pressable" @click="generateKhqrCheckout(true)">
                          {{ t('portal.generateNewQr') }}
                        </Button>
                      </div>
                    </div>

                    <div v-else-if="isTerminalFailure" key="qr-failed" class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-center text-xs text-destructive">
                      <p class="mb-2 capitalize">
                        Payment {{ statusResult?.status }}.
                      </p>
                      <Button type="button" size="sm" variant="outline" class="pressable" @click="generateKhqrCheckout(true)">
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
                          @click="verifyKhqrPayment(false)"
                        >
                          <Icon :name="checkingStatus ? 'i-lucide-loader-2' : 'i-lucide-refresh-cw'" class="mr-2 size-4" :class="checkingStatus ? 'animate-spin' : ''" />
                          {{ t('portal.checkPayment') }}
                        </Button>
                      </div>

                      <div
                        v-if="checkout.isSandbox"
                        class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-800 dark:text-amber-300"
                      >
                        Sandbox-only KHQR: real consumer ABA Mobile apps cannot scan Sandbox QRs (they show "Unknown"). Use the Pay by Card tab for interactive sandbox testing.
                      </div>
                    </div>
                  </Transition>
                </div>

                <div v-else key="inner-idle" />
              </Transition>
            </div>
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
