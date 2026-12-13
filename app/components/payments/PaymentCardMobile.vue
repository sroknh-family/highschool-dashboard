<script setup lang="ts">
import type { PaymentItemDTO, PaymentStatus } from '#shared/types/domain'

const props = withDefaults(defineProps<{
  item: PaymentItemDTO
  mode?: 'all' | 'alerts'
  busy?: boolean
  highlighted?: boolean
}>(), {
  mode: 'all',
  busy: false,
  highlighted: false,
})

defineEmits<{
  payFull: [item: PaymentItemDTO]
  partialPay: [item: PaymentItemDTO]
  markUnpaid: [item: PaymentItemDTO]
  delete: [item: PaymentItemDTO]
  remove: [item: PaymentItemDTO]
  editClass: [item: PaymentItemDTO]
  viewReceipt: [receiptId: string]
}>()

const { t } = useLocale()
const { formatMoney, formatClassLabel, formatPaymentMethod } = useFormatters()

function statusBadgeVariant(status: PaymentStatus): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'paid')
    return 'default'
  if (status === 'waived')
    return 'outline'
  if (status === 'partial')
    return 'secondary'
  return 'destructive'
}

const barTone = computed(() => {
  if (props.item.status === 'paid' || props.item.status === 'waived')
    return 'emerald'
  if (props.item.status === 'partial')
    return 'amber'
  return 'destructive'
})
</script>

<template>
  <Card
    class="motion-card"
    :class="highlighted ? 'row-updated border-emerald-500/40' : ''"
  >
    <CardContent class="space-y-3 p-4">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <p class="truncate font-medium">
              {{ item.fullName }}
            </p>
            <span v-if="item.studentCode" class="font-mono text-[11px] text-muted-foreground">
              {{ item.studentCode }}
            </span>
          </div>
          <div class="mt-1 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors hover:bg-muted"
              :class="item.classInfo ? 'border-border text-foreground' : 'border-dashed border-muted-foreground/40 text-muted-foreground'"
              @click="$emit('editClass', item)"
            >
              <Icon name="i-lucide-book-open" class="size-3 shrink-0" />
              <span>
                {{ item.classInfo ? `${formatClassLabel(item.classInfo)} · ${formatMoney(item.classInfo.price, item.classInfo.currency)}` : 'Set class' }}
              </span>
            </button>
            <Badge v-if="item.paidAmount > 0" variant="outline" class="text-[11px] font-normal">
              {{ formatPaymentMethod(item.paymentMethod) }}
            </Badge>
          </div>
          <p v-if="mode === 'alerts'" class="mt-1 text-xs text-muted-foreground">
            {{ item.contact || 'No contact on file' }}
            <template v-if="item.dueDate">
              · {{ t('payments.dueDate') }}: {{ item.dueDate }}
            </template>
          </p>
          <p v-else-if="item.note" class="mt-1 text-xs text-muted-foreground">
            {{ item.note }}
          </p>
        </div>
        <Badge :variant="statusBadgeVariant(item.status)" class="shrink-0 capitalize">
          {{ t(`status.${item.status}` as any) }}
        </Badge>
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between text-xs tabular-nums">
          <span class="text-muted-foreground">
            {{ formatMoney(item.paidAmount, item.currency) }} {{ mode === 'alerts' ? '/' : 'of' }} {{ formatMoney(item.amount, item.currency) }}
          </span>
          <span
            class="font-semibold"
            :class="item.remaining > 0 ? 'text-destructive' : 'text-foreground'"
          >
            {{ formatMoney(item.remaining, item.currency) }} left
          </span>
        </div>
        <MotionProgressBar
          :value="item.paidAmount"
          :max="item.amount"
          :tone="barTone"
        />
      </div>

      <p v-if="mode === 'alerts' && item.note" class="text-xs text-muted-foreground">
        {{ item.note }}
      </p>

      <div class="flex flex-wrap gap-2 pt-1">
        <Button
          v-if="item.status !== 'paid' && item.status !== 'waived'"
          size="sm"
          class="pressable flex-1"
          :disabled="busy"
          @click="$emit('payFull', item)"
        >
          {{ busy ? 'Updating...' : t('payments.payFull') }}
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="pressable flex-1"
          :disabled="busy"
          @click="$emit('partialPay', item)"
        >
          {{ t('payments.partialPay') }}
        </Button>
        <Button
          v-if="item.latestReceiptId"
          size="sm"
          variant="outline"
          class="pressable"
          @click="$emit('viewReceipt', item.latestReceiptId)"
        >
          <Icon name="i-lucide-receipt" class="mr-1 size-3.5" />
          {{ t('dashboard.viewReceipt') }}
        </Button>
        <Button
          v-if="mode === 'all' && item.status !== 'unpaid' && item.status !== 'waived'"
          size="sm"
          variant="ghost"
          class="pressable"
          :disabled="busy"
          @click="$emit('markUnpaid', item)"
        >
          {{ t('payments.markUnpaid') }}
        </Button>
        <Button
          v-if="mode === 'all' && item.paymentId"
          size="sm"
          variant="ghost"
          class="pressable text-muted-foreground"
          :disabled="busy"
          @click="$emit('delete', item)"
        >
          Clear
        </Button>
        <Button
          size="sm"
          variant="ghost"
          class="pressable text-destructive"
          :disabled="busy"
          @click="$emit('remove', item)"
        >
          Remove
        </Button>
      </div>
    </CardContent>
  </Card>
</template>
