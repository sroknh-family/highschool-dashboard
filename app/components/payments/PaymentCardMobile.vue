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
}>()

const { formatPrice, formatClassLabel } = useFormatters()

function statusBadgeVariant(status: PaymentStatus): 'default' | 'secondary' | 'destructive' {
  if (status === 'paid')
    return 'default'
  if (status === 'partial')
    return 'secondary'
  return 'destructive'
}

const barTone = computed(() => {
  if (props.item.status === 'paid')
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
          <p class="truncate font-medium">
            {{ item.fullName }}
          </p>
          <div class="mt-1 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors hover:bg-muted"
              :class="item.classInfo ? 'border-border text-foreground' : 'border-dashed border-muted-foreground/40 text-muted-foreground'"
              @click="$emit('editClass', item)"
            >
              <Icon name="i-lucide-book-open" class="size-3 shrink-0" />
              <span>
                {{ item.classInfo ? `${formatClassLabel(item.classInfo)} · ${formatPrice(item.classInfo.price, item.classInfo.currency)}` : 'Set class' }}
              </span>
            </button>
          </div>
          <p v-if="mode === 'alerts'" class="mt-1 text-xs text-muted-foreground">
            {{ item.contact || 'No contact on file' }}
          </p>
          <p v-else-if="item.note" class="mt-1 text-xs text-muted-foreground">
            {{ item.note }}
          </p>
        </div>
        <Badge :variant="statusBadgeVariant(item.status)" class="shrink-0 capitalize">
          {{ item.status }}
        </Badge>
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between text-xs tabular-nums">
          <span class="text-muted-foreground">
            Paid {{ formatPrice(item.paidAmount, item.currency) }} {{ mode === 'alerts' ? '/' : 'of' }} {{ formatPrice(item.amount, item.currency) }}
          </span>
          <span
            class="font-semibold"
            :class="mode === 'alerts' ? 'text-destructive' : 'text-foreground'"
          >
            {{ formatPrice(item.remaining, item.currency) }} left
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
          v-if="item.status !== 'paid'"
          size="sm"
          class="pressable flex-1"
          :disabled="busy"
          @click="$emit('payFull', item)"
        >
          {{ busy ? 'Updating...' : 'Pay Full' }}
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="pressable flex-1"
          :disabled="busy"
          @click="$emit('partialPay', item)"
        >
          Partial Pay
        </Button>
        <Button
          v-if="mode === 'all' && item.status !== 'unpaid'"
          size="sm"
          variant="ghost"
          class="pressable"
          :disabled="busy"
          @click="$emit('markUnpaid', item)"
        >
          Mark Unpaid
        </Button>
        <Button
          v-if="mode === 'all' && item.paymentId"
          size="sm"
          variant="ghost"
          class="pressable text-muted-foreground"
          :disabled="busy"
          @click="$emit('delete', item)"
        >
          Clear Record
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
