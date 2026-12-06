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
}>()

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
          <p v-if="mode === 'alerts'" class="text-xs text-muted-foreground">
            {{ item.contact || 'No contact on file' }}
          </p>
          <p v-else-if="item.note" class="mt-0.5 text-xs text-muted-foreground">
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
            Paid ${{ item.paidAmount }} {{ mode === 'alerts' ? '/' : 'of' }} ${{ item.amount }}
          </span>
          <span
            class="font-semibold"
            :class="mode === 'alerts' ? 'text-destructive' : 'text-foreground'"
          >
            ${{ item.remaining }} left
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
          class="pressable text-destructive"
          :disabled="busy"
          @click="$emit('delete', item)"
        >
          Delete
        </Button>
      </div>
    </CardContent>
  </Card>
</template>
