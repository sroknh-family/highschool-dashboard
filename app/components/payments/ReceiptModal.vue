<script setup lang="ts">
import type { ReceiptDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'
import { downloadReceiptPdf, saveOrShareReceiptImage } from '~/utils/exportPdf'

const props = defineProps<{
  receiptId: string | null
  initialReceipt?: ReceiptDTO | null
}>()

const emit = defineEmits<{
  close: []
}>()

const { t, displayCurrency } = useLocale()
const { settings, exchangeRateKhr } = useSchoolSettings()
const { formatMoney, formatDateTime, formatPaymentMethod } = useFormatters()

const receipt = ref<ReceiptDTO | null>(null)
const loading = ref(false)
const downloading = ref(false)
const savingImage = ref(false)

const receiptStatusBadge = computed<{ label: string, variant: 'default' | 'secondary' | 'outline' }>(() => {
  if (!receipt.value)
    return { label: 'Paid', variant: 'default' }
  if (receipt.value.amount_paid <= 0 && receipt.value.remaining_balance <= 0)
    return { label: t('status.waived'), variant: 'outline' }
  if (receipt.value.remaining_balance > 0)
    return { label: t('status.partial'), variant: 'secondary' }
  return { label: t('status.paid'), variant: 'default' }
})

watch([() => props.receiptId, () => props.initialReceipt], async ([id, preloaded]) => {
  if (!id && !preloaded) {
    receipt.value = null
    return
  }
  if (preloaded && (!id || preloaded.id === id)) {
    receipt.value = preloaded
    return
  }
  if (!id)
    return
  loading.value = true
  try {
    receipt.value = await $fetch<ReceiptDTO>(`/api/receipts/${id}`)
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to load receipt')
    emit('close')
  }
  finally {
    loading.value = false
  }
}, { immediate: true })

function handlePrint() {
  if (!import.meta.client)
    return
  window.print()
}

async function copyReceiptSummary() {
  if (!receipt.value)
    return
  const r = receipt.value
  const lines = [
    `${r.school_name_snapshot} — ${t('payments.receiptTitle')}`,
    `Receipt: ${r.receipt_number}`,
    `Student: ${r.student_name_snapshot}${r.student_code_snapshot ? ` (${r.student_code_snapshot})` : ''}`,
    `Class: ${r.class_name_snapshot || '—'}`,
    `Month: ${r.period.slice(0, 7)}`,
    `Paid: ${formatMoney(r.amount_paid, r.currency)} via ${formatPaymentMethod(r.payment_method)}${r.reference_no ? ` (Ref: ${r.reference_no})` : ''}`,
    `Remaining: ${formatMoney(r.remaining_balance, r.currency)}`,
    `Date: ${formatDateTime(r.payment_date)}`,
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    toast.success('Receipt summary copied')
  }
  catch {
    toast.error('Unable to copy receipt summary')
  }
}

async function handleSaveImage() {
  if (!receipt.value)
    return
  savingImage.value = true
  try {
    const mode = await saveOrShareReceiptImage(receipt.value, {
      displayCurrency: displayCurrency.value,
      exchangeRateKhr: exchangeRateKhr.value,
      logoUrl: settings.value.logo_url,
    })
    if (mode === 'downloaded')
      toast.success('Receipt PNG image saved')
  }
  catch {
    toast.error('Failed to save receipt image')
  }
  finally {
    savingImage.value = false
  }
}

async function handleDownloadPdf() {
  if (!receipt.value)
    return
  downloading.value = true
  try {
    await downloadReceiptPdf(receipt.value, {
      displayCurrency: displayCurrency.value,
      exchangeRateKhr: exchangeRateKhr.value,
      logoUrl: settings.value.logo_url,
    })
  }
  catch {
    toast.error('Failed to generate receipt PDF')
  }
  finally {
    downloading.value = false
  }
}
</script>

<template>
  <Dialog :open="Boolean(receiptId || initialReceipt)" @update:open="val => { if (!val) emit('close') }">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader class="no-print">
        <div class="flex items-center justify-between gap-2 pr-6">
          <div>
            <DialogTitle>{{ t('payments.receiptTitle') }}</DialogTitle>
            <DialogDescription>
              {{ receipt?.receipt_number || '' }}
            </DialogDescription>
          </div>
          <Transition name="fade-swap" mode="out-in">
            <Badge v-if="receipt" :key="receiptStatusBadge.label" :variant="receiptStatusBadge.variant" class="capitalize">
              {{ receiptStatusBadge.label }}
            </Badge>
          </Transition>
        </div>
      </DialogHeader>

      <Transition name="fade-swap" mode="out-in">
        <div v-if="loading" key="receipt-loading" class="space-y-3 py-6">
          <Skeleton class="h-16 w-full" />
          <Skeleton class="h-44 w-full" />
        </div>

        <div v-else-if="receipt" :key="`receipt-ready-${receipt.id}`" class="receipt-print-area space-y-4 rounded-xl border bg-background p-5 text-sm">
          <div class="flex items-start justify-between gap-3 border-b pb-4">
            <div class="flex items-center gap-3">
              <img
                v-if="settings.logo_url"
                :src="settings.logo_url"
                alt="Logo"
                class="size-11 rounded-lg border object-cover"
              >
              <div v-else class="flex size-11 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Icon name="i-lucide-graduation-cap" class="size-5" />
              </div>
              <div>
                <p class="text-base font-bold">
                  {{ receipt.school_name_snapshot }}
                </p>
                <p class="text-xs text-muted-foreground">
                  {{ t('payments.receiptTitle') }}
                </p>
              </div>
            </div>
            <div class="text-right">
              <p class="font-mono text-xs font-semibold text-primary">
                {{ receipt.receipt_number }}
              </p>
              <p class="text-xs text-muted-foreground">
                {{ formatDateTime(receipt.payment_date) }}
              </p>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-y-2.5 text-xs sm:text-sm">
            <span class="text-muted-foreground">{{ t('students.fullName') }}</span>
            <span class="text-right font-medium">{{ receipt.student_name_snapshot }}</span>

            <span class="text-muted-foreground">{{ t('students.code') }}</span>
            <span class="text-right font-mono">{{ receipt.student_code_snapshot || '—' }}</span>

            <span class="text-muted-foreground">{{ t('nav.classes') }}</span>
            <span class="text-right">{{ receipt.class_name_snapshot || '—' }}</span>

            <span class="text-muted-foreground">Month</span>
            <span class="text-right font-medium">{{ receipt.period.slice(0, 7) }}</span>

            <span class="text-muted-foreground">{{ t('payments.method') }}</span>
            <span class="text-right">{{ formatPaymentMethod(receipt.payment_method) }}</span>

            <template v-if="receipt.reference_no">
              <span class="text-muted-foreground">{{ t('payments.referenceNo') }}</span>
              <span class="text-right font-mono">{{ receipt.reference_no }}</span>
            </template>

            <span class="text-muted-foreground">{{ t('payments.issuedBy') }}</span>
            <span class="text-right">{{ receipt.issued_by_name }}</span>

            <template v-if="receipt.note">
              <span class="text-muted-foreground">{{ t('common.note') }}</span>
              <span class="text-right">{{ receipt.note }}</span>
            </template>
          </div>

          <div class="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-muted-foreground">{{ t('payments.amountPaid') }}</span>
              <span class="text-lg font-bold text-primary tabular-nums">
                {{ formatMoney(receipt.amount_paid, receipt.currency) }}
              </span>
            </div>
            <div class="flex items-center justify-between text-xs">
              <span class="text-muted-foreground">{{ t('payments.remainingBalance') }}</span>
              <span
                class="font-semibold tabular-nums"
                :class="receipt.remaining_balance > 0 ? 'text-destructive' : 'text-emerald-600'"
              >
                {{ formatMoney(receipt.remaining_balance, receipt.currency) }}
              </span>
            </div>
          </div>
        </div>

        <div v-else key="receipt-empty" />
      </Transition>

      <DialogFooter class="no-print flex-wrap gap-2">
        <Button type="button" variant="ghost" size="sm" class="pressable" :disabled="!receipt" @click="copyReceiptSummary">
          <Icon name="i-lucide-copy" class="mr-1.5 size-4" />
          Copy Text
        </Button>
        <Button type="button" variant="outline" size="sm" class="pressable" :disabled="!receipt || savingImage" @click="handleSaveImage">
          <Icon name="i-lucide-image" class="mr-1.5 size-4" />
          Save Image
        </Button>
        <Button type="button" variant="outline" size="sm" class="pressable" :disabled="!receipt" @click="handlePrint">
          <Icon name="i-lucide-printer" class="mr-1.5 size-4" />
          {{ t('payments.printReceipt') }}
        </Button>
        <Button type="button" size="sm" class="pressable" :disabled="!receipt || downloading" @click="handleDownloadPdf">
          <Icon name="i-lucide-download" class="mr-1.5 size-4" />
          {{ t('payments.downloadPdf') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
