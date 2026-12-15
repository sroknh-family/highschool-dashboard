<script setup lang="ts">
import type { AdminSummaryDTO, PaymentAlertItemDTO, ReceiptDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

const { t, displayCurrency } = useLocale()
const { exchangeRateKhr } = useSchoolSettings()
const { formatDate, formatDateTime, formatMoney, formatClassLabel, formatPaymentMethod } = useFormatters()

const { data: summary, pending, error, refresh } = useInstantFetch<AdminSummaryDTO>('/api/admin/summary', {
  key: 'admin-summary',
})

useLiveTopics(['payments', 'students', 'approvals', 'announcements', 'classes', 'documents', 'schedule'], () => refresh())

const editingAlert = ref<PaymentAlertItemDTO | null>(null)
const viewingReceiptId = ref<string | null>(null)
const preloadedReceipt = ref<ReceiptDTO | null>(null)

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
    <MotionPageHeader
      :title="t('dashboard.title')"
      :description="t('dashboard.description')"
    >
      <template #actions>
        <Button variant="outline" class="pressable" as-child>
          <NuxtLink to="/admin/payments?tab=alerts">
            <Icon name="i-lucide-bell-ring" class="mr-2 size-4" />
            {{ t('dashboard.unpaidAlerts') }}
          </NuxtLink>
        </Button>
        <Button variant="outline" class="pressable" as-child>
          <NuxtLink to="/admin/payments">
            <Icon name="i-lucide-credit-card" class="mr-2 size-4" />
            {{ t('dashboard.managePayments') }}
          </NuxtLink>
        </Button>
        <Button class="pressable" as-child>
          <NuxtLink to="/admin/announcements">
            <Icon name="i-lucide-megaphone" class="mr-2 size-4" />
            {{ t('dashboard.postAnnouncement') }}
          </NuxtLink>
        </Button>
      </template>
    </MotionPageHeader>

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

    <Alert
      v-if="summary && (summary.pendingUserApprovals > 0 || summary.pendingClassRequests > 0 || summary.unassignedStudentsCount > 0)"
      class="border-amber-500/40 bg-amber-500/5"
    >
      <Icon name="i-lucide-bell" class="size-4 text-amber-600" />
      <AlertTitle>{{ t('dashboard.actionNeeded') }}</AlertTitle>
      <AlertDescription class="mt-2 flex flex-wrap items-center gap-2">
        <Button
          v-if="summary.pendingUserApprovals > 0"
          size="sm"
          variant="outline"
          class="pressable border-amber-500/40 bg-background"
          as-child
        >
          <NuxtLink to="/admin/approvals">
            <Icon name="i-lucide-user-check" class="mr-1.5 size-3.5 text-amber-600" />
            {{ summary.pendingUserApprovals }} new Telegram account(s)
          </NuxtLink>
        </Button>
        <Button
          v-if="summary.pendingClassRequests > 0"
          size="sm"
          variant="outline"
          class="pressable border-amber-500/40 bg-background"
          as-child
        >
          <NuxtLink to="/admin/approvals">
            <Icon name="i-lucide-book-open-check" class="mr-1.5 size-3.5 text-amber-600" />
            {{ summary.pendingClassRequests }} class application(s)
          </NuxtLink>
        </Button>
        <Button
          v-if="summary.unassignedStudentsCount > 0"
          size="sm"
          variant="outline"
          class="pressable border-amber-500/40 bg-background"
          as-child
        >
          <NuxtLink to="/admin/students?classId=none&status=active">
            <Icon name="i-lucide-users" class="mr-1.5 size-3.5 text-amber-600" />
            {{ summary.unassignedStudentsCount }} {{ t('dashboard.unassignedStudents') }}
          </NuxtLink>
        </Button>
      </AlertDescription>
    </Alert>

    <div v-if="pending && !summary" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Card v-for="i in 6" :key="i">
        <CardHeader class="pb-2">
          <Skeleton class="h-4 w-28" />
        </CardHeader>
        <CardContent class="space-y-2">
          <Skeleton class="h-8 w-20" />
          <Skeleton class="h-3 w-36" />
        </CardContent>
      </Card>
    </div>

    <div v-else-if="summary" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <MotionStatCard
        :title="t('dashboard.totalStudents')"
        :value="summary.totalStudents"
        icon="i-lucide-users"
        :delay="20"
      >
        <template #subtitle>
          <NuxtLink to="/admin/students" class="hover:underline">
            {{ t('dashboard.studentsEnrolled') }}
          </NuxtLink>
        </template>
      </MotionStatCard>

      <MotionStatCard
        :title="t('dashboard.activeStudents')"
        :value="summary.totalActiveStudents"
        icon="i-lucide-user-check"
        icon-class="text-emerald-600"
        :delay="50"
      >
        <template #subtitle>
          <NuxtLink v-if="summary.pendingApprovals > 0" to="/admin/approvals" class="font-medium text-amber-600 underline">
            {{ summary.pendingApprovals }} {{ t('dashboard.pendingApprovals') }}
          </NuxtLink>
          <span v-else>{{ t('common.active') }}</span>
        </template>
      </MotionStatCard>

      <MotionStatCard
        :title="t('dashboard.newRegistrations')"
        :value="summary.newRegistrationsThisMonth"
        icon="i-lucide-user-plus"
        icon-class="text-primary"
        :delay="80"
      >
        <template #subtitle>
          {{ t('dashboard.thisMonth') }} ({{ summary.currentMonth }})
        </template>
      </MotionStatCard>

      <MotionStatCard
        :title="t('dashboard.paidThisMonth')"
        :value="summary.paidCount"
        icon="i-lucide-check-circle-2"
        icon-class="text-emerald-600"
        :delay="110"
      >
        <template #subtitle>
          <MotionAnimatedNumber :value="summary.partialCount" /> {{ t('status.partial') }} ·
          <MotionAnimatedNumber :value="summary.waivedCount" /> {{ t('status.waived') }}
        </template>
      </MotionStatCard>

      <MotionStatCard
        :title="t('dashboard.unpaidAlerts')"
        :value="summary.alertCount"
        icon="i-lucide-bell-ring"
        icon-class="text-amber-500"
        :delay="140"
      >
        <template #subtitle>
          <NuxtLink to="/admin/payments?tab=alerts" class="underline hover:text-foreground">
            {{ formatMoney(summary.monthlyTotalRemaining, 'USD') }} {{ t('payments.remaining') }}
            <template v-if="summary.overdueCount > 0">
              ({{ summary.overdueCount }} {{ t('status.overdue') }})
            </template>
          </NuxtLink>
        </template>
      </MotionStatCard>

      <MotionStatCard
        :title="`${t('dashboard.monthlyRevenue')} (${summary.currentMonth})`"
        icon="i-lucide-wallet"
        icon-class="text-primary"
        :delay="170"
        :progress-value="summary.monthlyTotalPaid"
        :progress-max="summary.monthlyTotalExpected"
      >
        <template #value>
          <span class="tabular-nums">{{ formatMoney(summary.monthlyTotalPaid, 'USD') }}</span>
        </template>
        <template #subtitle>
          <span>{{ t('dashboard.ofExpected', { amount: formatMoney(summary.monthlyTotalExpected, 'USD') }) }}</span>
          <span
            v-if="summary.revenueGrowthPercent !== null"
            class="ml-1.5 font-medium tabular-nums"
            :class="summary.revenueGrowthPercent >= 0 ? 'text-emerald-600' : 'text-amber-600'"
          >
            ({{ summary.revenueGrowthPercent >= 0 ? '+' : '' }}{{ summary.revenueGrowthPercent }}%)
          </span>
        </template>
      </MotionStatCard>
    </div>

    <div v-if="summary" class="grid gap-6 lg:grid-cols-12">
      <!-- Row 1: 6-Month Revenue Chart + Collection Health & Payment Methods -->
      <MotionReveal :delay="190" class="lg:col-span-7">
        <Card class="motion-card h-full">
          <CardHeader class="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle class="text-base">
                {{ t('dashboard.revenueChartTitle') }}
              </CardTitle>
              <CardDescription>
                {{ t('dashboard.revenueChartDesc') }}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" as-child>
              <NuxtLink to="/admin/reports">
                {{ t('nav.reports') }}
                <Icon name="i-lucide-arrow-right" class="ml-1 size-3.5" />
              </NuxtLink>
            </Button>
          </CardHeader>
          <CardContent>
            <ClientOnly>
              <BarChart
                v-if="chartData.length > 0"
                :key="`rev-${displayCurrency}`"
                class="h-[260px]"
                :data="chartData"
                index="label"
                :categories="['expected', 'collected']"
                :colors="['var(--chart-2)', 'var(--chart-1)']"
                :y-formatter="chartYFormatter"
                :rounded-corners="6"
              />
              <template #fallback>
                <Skeleton class="h-[260px] w-full" />
              </template>
            </ClientOnly>
          </CardContent>
        </Card>
      </MotionReveal>

      <MotionReveal :delay="210" class="lg:col-span-5">
        <DashboardCollectionHealthCard :summary="summary" />
      </MotionReveal>

      <!-- Row 2: Class Performance Leaderboard + Teaching Schedule & Library Pulse -->
      <MotionReveal :delay="220" class="lg:col-span-7">
        <DashboardClassLeaderboardCard :items="summary.classPerformance" />
      </MotionReveal>

      <MotionReveal :delay="230" class="lg:col-span-5">
        <DashboardTodayScheduleCard
          :slots="summary.weeklySchedule"
          :classes="summary.classPerformance"
          :library-pulse="summary.libraryPulse"
        />
      </MotionReveal>

      <!-- Row 3: Grade 7-12 Overview + Recent Payment Activities -->
      <MotionReveal :delay="240" class="lg:col-span-5">
        <DashboardGradeDistributionCard :grades="summary.gradeDistribution" />
      </MotionReveal>

      <MotionReveal :delay="250" class="lg:col-span-7">
        <Card class="motion-card h-full">
          <CardHeader class="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle class="text-base">
                {{ t('dashboard.recentPaymentsTitle') }}
              </CardTitle>
              <CardDescription>
                {{ t('dashboard.recentPaymentsDesc') }}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div v-if="summary.recentPayments.length === 0" class="py-8 text-center text-sm text-muted-foreground">
              No payments recorded yet.
            </div>
            <div v-else class="divide-y">
              <div
                v-for="act in summary.recentPayments"
                :key="act.paymentId"
                class="flex items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <NuxtLink :to="`/admin/students/${act.studentId}`" class="truncate font-medium hover:underline">
                      {{ act.fullName }}
                    </NuxtLink>
                    <Badge variant="outline" class="shrink-0 text-[10px] font-normal">
                      {{ formatPaymentMethod(act.paymentMethod) }}
                    </Badge>
                  </div>
                  <p class="truncate text-xs text-muted-foreground">
                    {{ act.period }} · {{ formatDateTime(act.paidAt) }}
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
                    variant="outline"
                    class="h-7 px-2 text-xs"
                    @click="openReceipt(act.receiptId)"
                  >
                    <Icon name="i-lucide-receipt" class="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </MotionReveal>
    </div>

    <!-- Reminders & Pending Approvals -->
    <MotionReveal :delay="240">
      <Transition name="fade-swap" mode="out-in">
        <Card v-if="summary && summary.unpaidAlerts.length > 0" key="summary-alerts" class="motion-card">
          <CardHeader class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle class="flex items-center gap-2 text-base">
                <Icon name="i-lucide-alert-circle" class="size-4 shrink-0 text-destructive" />
                <span>{{ t('dashboard.remindersTitle') }} ({{ summary.currentMonth }})</span>
              </CardTitle>
              <CardDescription>
                {{ t('dashboard.remindersDesc') }}
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" class="pressable w-fit" as-child>
              <NuxtLink to="/admin/payments?tab=alerts">
                {{ t('dashboard.managePayments') }}
              </NuxtLink>
            </Button>
          </CardHeader>
          <CardContent>
            <TransitionGroup name="list" tag="div" class="divide-y">
              <div
                v-for="alert in summary.unpaidAlerts"
                :key="alert.studentId"
                class="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <NuxtLink :to="`/admin/students/${alert.studentId}`" class="font-medium hover:underline">
                    {{ alert.fullName }}
                  </NuxtLink>
                  <Badge v-if="alert.classInfo" variant="outline" class="text-[11px] font-normal">
                    {{ formatClassLabel(alert.classInfo) }}
                  </Badge>
                  <span v-if="alert.contact" class="text-xs text-muted-foreground">{{ alert.contact }}</span>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs text-muted-foreground tabular-nums">
                    {{ formatMoney(alert.paidAmount, alert.currency) }} / {{ formatMoney(alert.amount, alert.currency) }}
                  </span>
                  <Badge :variant="alert.status === 'partial' ? 'secondary' : 'destructive'" class="capitalize tabular-nums">
                    {{ t(`status.${alert.status}` as any) }} · {{ formatMoney(alert.remaining, alert.currency) }}
                  </Badge>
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
            </TransitionGroup>
          </CardContent>
        </Card>

        <Card v-else-if="summary && summary.unpaidAlerts.length === 0" key="summary-all-paid" class="motion-card">
          <CardContent class="flex flex-wrap items-center justify-between gap-4 py-5">
            <div class="flex items-center gap-3">
              <MotionStateIllustration name="all-paid" size="md" />
              <div>
                <p class="font-medium">
                  {{ t('dashboard.allPaidTitle', { month: summary.currentMonth }) }}
                </p>
                <p class="text-sm text-muted-foreground">
                  {{ t('dashboard.allPaidDesc') }}
                </p>
              </div>
            </div>
            <Button size="sm" variant="outline" class="pressable" as-child>
              <NuxtLink to="/admin/payments">
                {{ t('dashboard.managePayments') }}
              </NuxtLink>
            </Button>
          </CardContent>
        </Card>
      </Transition>
    </MotionReveal>

    <MotionReveal v-if="summary?.latestAnnouncement" :delay="270">
      <Card class="motion-card">
        <CardHeader class="flex flex-row items-start justify-between gap-4">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <Badge v-if="summary.latestAnnouncement.pinned" variant="secondary">
                Pinned
              </Badge>
              <span class="text-xs text-muted-foreground">
                {{ formatDate(summary.latestAnnouncement.created_at) }}
              </span>
            </div>
            <CardTitle>{{ summary.latestAnnouncement.title }}</CardTitle>
          </div>
          <Button variant="ghost" size="sm" class="pressable shrink-0" as-child>
            <NuxtLink to="/admin/announcements">
              View all
            </NuxtLink>
          </Button>
        </CardHeader>
        <CardContent>
          <p class="whitespace-pre-line text-sm text-muted-foreground">
            {{ summary.latestAnnouncement.body }}
          </p>
        </CardContent>
      </Card>
    </MotionReveal>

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
