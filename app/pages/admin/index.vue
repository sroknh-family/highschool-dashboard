<script setup lang="ts">
import type { AdminSummaryDTO, PaymentAlertItemDTO, ReceiptDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t, displayCurrency } = useLocale()
const { exchangeRateKhr } = useSchoolSettings()
const { formatClassLabel, formatDateTime, formatMoney, formatPaymentMethod } = useFormatters()

const { data: summary, pending, error, refresh } = useInstantFetch<AdminSummaryDTO>('/api/admin/summary', {
  key: 'admin-summary',
})

useLiveTopics(['payments', 'students', 'approvals', 'announcements', 'classes', 'documents', 'schedule', 'settings'], () => refresh())

const editingAlert = ref<PaymentAlertItemDTO | null>(null)
const viewingReceiptId = ref<string | null>(null)
const preloadedReceipt = ref<ReceiptDTO | null>(null)
const activityTab = ref<'unpaid' | 'recent'>('unpaid')

const chartData = computed(() => {
  const rate = exchangeRateKhr.value
  const isKhr = displayCurrency.value === 'KHR'
  return (summary.value?.revenueByMonth ?? []).map(p => ({
    label: p.label,
    expected: isKhr ? Math.round((p.expected * rate) / 100) * 100 : p.expected,
    collected: isKhr ? Math.round((p.collected * rate) / 100) * 100 : p.collected,
  }))
})

function chartYFormatter(val: number | Date) {
  const n = typeof val === 'number' ? val : 0
  if (displayCurrency.value === 'KHR')
    return `${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)} ៛`
  return `$${new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)}`
}

async function handlePaymentSaved(receipt?: ReceiptDTO | null) {
  invalidateFetchCache('admin-summary')
  invalidateFetchCache('payments-')
  invalidateFetchCache('admin-reports-')
  invalidateFetchCache('admin-students')
  invalidateFetchCache('student-')
  notifyLiveChange(['payments'])
  await refresh()
  if (receipt) {
    toast.success(`Receipt ${receipt.receipt_number} issued`, {
      action: {
        label: t('dashboard.viewReceipt'),
        onClick: () => {
          preloadedReceipt.value = receipt
          viewingReceiptId.value = receipt.id
        },
      },
    })
  }
}

function openReceipt(id: string | null) {
  if (!id)
    return
  preloadedReceipt.value = null
  viewingReceiptId.value = id
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-col">
      <DashboardWelcomeHeroRow
        :slots="summary?.weeklySchedule ?? []"
        :classes="summary?.classPerformance ?? []"
        :summary="summary"
      />

      <!-- Quiet inline attention strip -->
      <MotionSmoothCollapse
        :open="Boolean(summary && (summary.pendingUserApprovals > 0 || summary.pendingClassRequests > 0 || summary.unassignedStudentsCount > 0))"
      >
        <div v-if="summary" class="pt-6">
          <div
            class="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border bg-muted/30 px-3.5 py-2 text-xs text-muted-foreground"
          >
            <span class="font-medium text-foreground">{{ t('dashboard.actionNeeded') }}:</span>
            <NuxtLink v-if="summary.pendingUserApprovals > 0" to="/admin/approvals" class="motion-pill text-primary hover:underline">
              {{ summary.pendingUserApprovals }} new account(s)
            </NuxtLink>
            <NuxtLink v-if="summary.pendingClassRequests > 0" to="/admin/approvals#class-requests" class="motion-pill text-primary hover:underline">
              {{ summary.pendingClassRequests }} class request(s)
            </NuxtLink>
            <NuxtLink v-if="summary.unassignedStudentsCount > 0" to="/admin/students?classId=none&status=active" class="motion-pill text-primary hover:underline">
              {{ summary.unassignedStudentsCount }} {{ t('dashboard.unassignedStudents') }}
            </NuxtLink>
          </div>
        </div>
      </MotionSmoothCollapse>
    </div>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load summary</AlertTitle>
      <AlertDescription class="flex items-center justify-between gap-4">
        <span>{{ error.message }}</span>
        <Button size="sm" variant="outline" class="pressable" @click="refresh()">
          {{ t('common.retry') }}
        </Button>
      </AlertDescription>
    </Alert>

    <!-- 4 Focused KPI Cards -->
    <Transition name="fade-swap" mode="out-in">
      <div v-if="pending && !summary" key="kpi-skeleton" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card v-for="i in 4" :key="i">
          <CardHeader class="pb-2">
            <Skeleton class="h-4 w-24" />
          </CardHeader>
          <CardContent class="space-y-2">
            <Skeleton class="h-7 w-20" />
            <Skeleton class="h-3 w-32" />
          </CardContent>
        </Card>
      </div>

      <div v-else-if="summary" key="kpi-grid" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MotionStatCard
          :title="t('dashboard.activeStudents')"
          :value="summary.totalActiveStudents"
          icon="i-lucide-users"
          :delay="20"
        >
          <template #subtitle>
            <NuxtLink to="/admin/students" class="hover:underline">
              {{ summary.totalStudents }} total · +{{ summary.newRegistrationsThisMonth }} this month
            </NuxtLink>
          </template>
        </MotionStatCard>

        <MotionStatCard
          :title="`${t('dashboard.monthlyRevenue')} (${summary.currentMonth})`"
          icon="i-lucide-wallet"
          icon-class="text-primary"
          :delay="50"
          :progress-value="summary.monthlyTotalPaid"
          :progress-max="summary.monthlyTotalExpected"
        >
          <template #value>
            <span class="tabular-nums">{{ formatMoney(summary.monthlyTotalPaid, 'USD') }}</span>
          </template>
          <template #subtitle>
            <NuxtLink to="/admin/reports" class="hover:underline">
              <span>{{ summary.collectionRate }}% of {{ formatMoney(summary.monthlyTotalExpected, 'USD') }}</span>
              <span
                v-if="summary.revenueGrowthPercent !== null"
                class="ml-1 font-medium tabular-nums"
                :class="summary.revenueGrowthPercent >= 0 ? 'text-emerald-600' : 'text-amber-600'"
              >
                ({{ summary.revenueGrowthPercent >= 0 ? '+' : '' }}{{ summary.revenueGrowthPercent }}%)
              </span>
            </NuxtLink>
          </template>
        </MotionStatCard>

        <MotionStatCard
          :title="t('dashboard.unpaidAlerts')"
          icon="i-lucide-bell-ring"
          icon-class="text-amber-500"
          :delay="80"
        >
          <template #value>
            <span class="tabular-nums">{{ formatMoney(summary.monthlyTotalRemaining, 'USD') }}</span>
          </template>
          <template #subtitle>
            <NuxtLink to="/admin/payments?tab=alerts" class="hover:underline">
              {{ summary.alertCount }} student(s)
              <template v-if="summary.overdueCount > 0">
                · {{ summary.overdueCount }} overdue
              </template>
            </NuxtLink>
          </template>
        </MotionStatCard>

        <MotionStatCard
          :title="t('dashboard.pendingApprovals')"
          :value="summary.pendingApprovals"
          icon="i-lucide-user-check"
          icon-class="text-primary"
          :delay="110"
        >
          <template #subtitle>
            <NuxtLink to="/admin/approvals" class="hover:underline">
              {{ summary.pendingUserApprovals }} accounts · {{ summary.pendingClassRequests }} class requests
            </NuxtLink>
          </template>
        </MotionStatCard>
      </div>
    </Transition>

    <div v-if="summary" class="grid gap-6 lg:grid-cols-12">
      <!-- Row 1 Left: Revenue Chart + Payment Methods Footer -->
      <MotionReveal :delay="120" class="lg:col-span-7">
        <Card class="motion-card flex h-full flex-col">
          <CardHeader class="flex flex-row items-center justify-between gap-2 pb-2">
            <div>
              <CardTitle class="text-base font-semibold">
                {{ t('dashboard.revenueChartTitle') }}
              </CardTitle>
              <CardDescription>
                {{ t('dashboard.revenueChartDesc') }}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" class="group pressable h-8 text-xs text-muted-foreground" as-child>
              <NuxtLink to="/admin/reports">
                {{ t('nav.reports') }}
                <Icon name="i-lucide-arrow-right" class="motion-icon-nudge ml-1 size-3.5" />
              </NuxtLink>
            </Button>
          </CardHeader>
          <CardContent class="flex-1">
            <ClientOnly>
              <BarChart
                v-if="chartData.length > 0"
                :key="`rev-${displayCurrency}`"
                class="h-[240px]"
                :data="chartData"
                index="label"
                :categories="['expected', 'collected']"
                :colors="['var(--chart-2)', 'var(--chart-1)']"
                :y-formatter="chartYFormatter"
                :rounded-corners="6"
              />
              <template #fallback>
                <Skeleton class="h-[240px] w-full" />
              </template>
            </ClientOnly>
          </CardContent>
          <div class="flex flex-wrap items-center gap-x-5 gap-y-1 border-t px-6 py-3 text-xs text-muted-foreground">
            <span
              v-for="pm in summary.paymentMethodBreakdown"
              :key="pm.method"
              class="tabular-nums"
            >
              {{ formatPaymentMethod(pm.method) }}:
              <strong class="font-medium text-foreground">{{ formatMoney(pm.amount, 'USD') }}</strong>
              <span class="text-muted-foreground">({{ pm.count }})</span>
            </span>
          </div>
        </Card>
      </MotionReveal>

      <!-- Row 1 Right: Class Collection -->
      <MotionReveal :delay="160" class="lg:col-span-5">
        <DashboardClassLeaderboardCard class="motion-card" :items="summary.classPerformance" />
      </MotionReveal>

      <!-- Row 2: Grade 7-12 3D Cylinder Canvas -->
      <MotionReveal :delay="180" class="lg:col-span-12">
        <DashboardGradeCylinderCanvasCard :grades="summary.gradeDistribution" />
      </MotionReveal>

      <!-- Row 2 Left: Unpaid & Recent Payments Tabs -->
      <MotionReveal :delay="200" class="lg:col-span-7">
        <Card class="motion-card flex h-full flex-col">
          <CardHeader class="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
            <div class="inline-flex rounded-lg bg-muted/60 p-1">
              <button
                type="button"
                class="motion-pill pressable rounded-md px-3 py-1 text-xs font-medium transition-colors"
                :class="activityTab === 'unpaid' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
                @click="activityTab = 'unpaid'"
              >
                {{ t('dashboard.unpaidAlerts') }} ({{ summary.unpaidAlerts.length }})
              </button>
              <button
                type="button"
                class="motion-pill pressable rounded-md px-3 py-1 text-xs font-medium transition-colors"
                :class="activityTab === 'recent' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
                @click="activityTab = 'recent'"
              >
                {{ t('dashboard.recentPaymentsTitle') }}
              </button>
            </div>

            <Button size="sm" variant="ghost" class="group pressable h-8 text-xs text-muted-foreground" as-child>
              <NuxtLink :to="activityTab === 'unpaid' ? '/admin/payments?tab=alerts' : '/admin/payments'">
                View all
                <Icon name="i-lucide-arrow-right" class="motion-icon-nudge ml-1 size-3.5" />
              </NuxtLink>
            </Button>
          </CardHeader>

          <CardContent class="flex-1">
            <Transition name="tab-swap" mode="out-in">
              <!-- Unpaid Alerts Tab -->
              <div v-if="activityTab === 'unpaid'" key="tab-unpaid">
                <div v-if="summary.unpaidAlerts.length === 0" class="flex items-center gap-3 py-8 text-sm text-muted-foreground">
                  <Icon name="i-lucide-check-circle-2" class="size-5 shrink-0 text-emerald-600" />
                  <span>{{ t('dashboard.allPaidTitle', { month: summary.currentMonth }) }}</span>
                </div>
                <div v-else class="divide-y">
                  <div
                    v-for="alert in summary.unpaidAlerts"
                    :key="alert.studentId"
                    class="motion-row -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-2.5 text-sm first:pt-2 last:pb-2"
                  >
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-2">
                        <NuxtLink :to="`/admin/students/${alert.studentId}`" class="font-medium hover:underline">
                          {{ alert.fullName }}
                        </NuxtLink>
                        <Badge v-if="alert.isOverdue" variant="destructive" class="h-4 px-1.5 text-[10px]">
                          {{ t('status.overdue') }}
                        </Badge>
                        <span v-if="alert.classes && alert.classes.length > 0" class="text-xs text-muted-foreground">
                          {{ alert.classes.map(c => formatClassLabel(c)).join(' + ') }}
                        </span>
                      </div>
                    </div>
                    <div class="flex shrink-0 items-center gap-2.5">
                      <span class="text-xs font-medium text-destructive tabular-nums">
                        {{ formatMoney(alert.remaining, alert.currency) }} due
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        class="pressable h-7 px-2.5 text-xs"
                        @click="editingAlert = alert"
                      >
                        {{ t('dashboard.recordPayment') }}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Recent Payments Tab -->
              <div v-else key="tab-recent">
                <div v-if="summary.recentPayments.length === 0" class="py-8 text-center text-sm text-muted-foreground">
                  No payments recorded yet.
                </div>
                <div v-else class="divide-y">
                  <div
                    v-for="act in summary.recentPayments"
                    :key="act.paymentId"
                    class="motion-row -mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-2.5 text-sm first:pt-2 last:pb-2"
                  >
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <NuxtLink :to="`/admin/students/${act.studentId}`" class="truncate font-medium hover:underline">
                          {{ act.fullName }}
                        </NuxtLink>
                        <span class="text-xs text-muted-foreground">· {{ formatPaymentMethod(act.paymentMethod) }}</span>
                        <span v-if="act.referenceNo" class="font-mono text-[11px] text-primary">
                          · {{ act.referenceNo }}
                        </span>
                      </div>
                      <p class="truncate text-xs text-muted-foreground">
                        {{ act.className || act.period }} · {{ formatDateTime(act.paidAt) }}
                      </p>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                      <span class="font-semibold text-emerald-600 tabular-nums">
                        +{{ formatMoney(act.amountPaid, act.currency) }}
                      </span>
                      <Button
                        v-if="act.receiptId"
                        type="button"
                        size="sm"
                        variant="ghost"
                        class="pressable h-7 px-2 text-xs text-muted-foreground"
                        @click="openReceipt(act.receiptId)"
                      >
                        <Icon name="i-lucide-receipt" class="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </Transition>
          </CardContent>
        </Card>
      </MotionReveal>

      <!-- Row 2 Right: Schedule, Grades & Library -->
      <MotionReveal :delay="240" class="lg:col-span-5">
        <DashboardTodayScheduleCard
          class="motion-card"
          :slots="summary.weeklySchedule"
          :classes="summary.classPerformance"
          :grades="summary.gradeDistribution"
          :library-pulse="summary.libraryPulse"
          :announcement="summary.latestAnnouncement"
        />
      </MotionReveal>
    </div>

    <PaymentsPaymentDialog
      :item="editingAlert"
      :month="summary?.currentMonth || new Date().toISOString().slice(0, 7)"
      @close="editingAlert = null"
      @saved="handlePaymentSaved"
    />

    <PaymentsReceiptModal
      :receipt-id="viewingReceiptId"
      :initial-receipt="preloadedReceipt"
      @close="viewingReceiptId = null; preloadedReceipt = null"
    />
  </div>
</template>
