<script setup lang="ts">
import type { AdminSummaryDTO, PaymentMethod } from '#shared/types/domain'

const props = defineProps<{
  summary: AdminSummaryDTO
}>()

const { t } = useLocale()
const { formatMoney, formatPaymentMethod } = useFormatters()

const RING_RADIUS = 38
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

const dashOffset = computed(() => {
  const pct = Math.max(0, Math.min(100, props.summary.collectionRate))
  return RING_CIRCUMFERENCE * (1 - pct / 100)
})

const rateStrokeClass = computed(() => {
  if (props.summary.collectionRate >= 80)
    return 'stroke-emerald-500'
  if (props.summary.collectionRate >= 45)
    return 'stroke-amber-500'
  return 'stroke-primary'
})

const totalPaidByMethods = computed(() =>
  props.summary.paymentMethodBreakdown.reduce((sum, item) => sum + item.amount, 0),
)

const statusBreakdown = computed(() => [
  { key: 'paid', count: props.summary.paidCount, variant: 'default' as const },
  { key: 'partial', count: props.summary.partialCount, variant: 'secondary' as const },
  { key: 'unpaid', count: props.summary.unpaidCount, variant: 'destructive' as const },
  { key: 'overdue', count: props.summary.overdueCount, variant: 'destructive' as const },
  { key: 'waived', count: props.summary.waivedCount, variant: 'outline' as const },
].filter(item => item.count > 0 || item.key === 'paid' || item.key === 'unpaid'))

function methodIcon(method: PaymentMethod): string {
  if (method === 'khqr')
    return 'i-lucide-qr-code'
  if (method === 'bank_transfer')
    return 'i-lucide-landmark'
  return 'i-lucide-banknote'
}

function methodShare(amount: number): number {
  if (totalPaidByMethods.value <= 0)
    return 0
  return Math.round((amount / totalPaidByMethods.value) * 100)
}
</script>

<template>
  <Card class="motion-card flex h-full flex-col">
    <CardHeader class="flex flex-row items-start justify-between gap-2 pb-3">
      <div>
        <CardTitle class="text-base">
          {{ t('dashboard.collectionHealth') }}
        </CardTitle>
        <CardDescription>
          {{ t('dashboard.collectionHealthDesc') }}
        </CardDescription>
      </div>
      <Badge
        v-if="summary.revenueGrowthPercent !== null"
        :variant="summary.revenueGrowthPercent >= 0 ? 'default' : 'secondary'"
        class="shrink-0 tabular-nums"
      >
        <Icon
          :name="summary.revenueGrowthPercent >= 0 ? 'i-lucide-trending-up' : 'i-lucide-trending-down'"
          class="mr-1 size-3"
        />
        {{ summary.revenueGrowthPercent >= 0 ? '+' : '' }}{{ summary.revenueGrowthPercent }}%
      </Badge>
    </CardHeader>

    <CardContent class="flex flex-1 flex-col justify-between gap-5">
      <!-- Radial Progress + Status Pills -->
      <div class="flex items-center gap-4">
        <div class="relative flex size-24 shrink-0 items-center justify-center">
          <svg class="size-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
            <circle
              cx="48"
              cy="48"
              :r="RING_RADIUS"
              fill="none"
              stroke-width="8"
              class="stroke-muted"
            />
            <circle
              cx="48"
              cy="48"
              :r="RING_RADIUS"
              fill="none"
              stroke-width="8"
              stroke-linecap="round"
              :class="rateStrokeClass"
              :stroke-dasharray="RING_CIRCUMFERENCE"
              :stroke-dashoffset="dashOffset"
              style="transition: stroke-dashoffset 0.7s ease"
            />
          </svg>
          <div class="absolute inset-0 flex flex-col items-center justify-center">
            <span class="text-lg font-bold leading-none tabular-nums">
              {{ summary.collectionRate }}%
            </span>
          </div>
        </div>

        <div class="min-w-0 flex-1 space-y-2">
          <div class="text-xs text-muted-foreground tabular-nums">
            <span class="font-semibold text-foreground">{{ formatMoney(summary.monthlyTotalPaid, 'USD') }}</span>
            / {{ formatMoney(summary.monthlyTotalExpected, 'USD') }}
            <span v-if="summary.revenueGrowthPercent !== null" class="block text-[11px]">
              {{ t('dashboard.vsLastMonth') }} ({{ formatMoney(summary.previousMonthCollected, 'USD') }})
            </span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <NuxtLink
              v-for="item in statusBreakdown"
              :key="item.key"
              :to="`/admin/payments?status=${item.key}`"
            >
              <Badge :variant="item.variant" class="cursor-pointer text-[11px] capitalize transition-opacity hover:opacity-80 tabular-nums">
                {{ t(`status.${item.key}` as any) }}: {{ item.count }}
              </Badge>
            </NuxtLink>
          </div>
        </div>
      </div>

      <!-- Payment Methods Breakdown -->
      <div class="space-y-2.5 border-t pt-3.5">
        <p class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {{ t('dashboard.paymentMethods') }}
        </p>
        <div class="space-y-2">
          <div
            v-for="item in summary.paymentMethodBreakdown"
            :key="item.method"
            class="space-y-1 text-xs"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-1.5 font-medium">
                <Icon :name="methodIcon(item.method)" class="size-3.5 text-primary" />
                {{ formatPaymentMethod(item.method) }}
                <span class="font-normal text-muted-foreground">({{ item.count }})</span>
              </span>
              <span class="font-semibold tabular-nums">
                {{ formatMoney(item.amount, 'USD') }}
                <span class="font-normal text-muted-foreground">· {{ methodShare(item.amount) }}%</span>
              </span>
            </div>
            <MotionProgressBar
              :value="item.amount"
              :max="Math.max(totalPaidByMethods, 1)"
              :tone="item.method === 'khqr' ? 'primary' : item.method === 'cash' ? 'emerald' : 'amber'"
            />
          </div>
        </div>
      </div>
    </CardContent>
  </Card>
</template>
