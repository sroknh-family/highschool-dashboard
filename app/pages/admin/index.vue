<script setup lang="ts">
import type { AdminSummaryDTO } from '#shared/types/domain'

definePageMeta({
  middleware: 'auth',
})

const { formatDate } = useFormatters()
const { data: summary, pending, error, refresh } = useInstantFetch<AdminSummaryDTO>('/api/admin/summary', {
  key: 'admin-summary',
})

useLiveTopics(['payments', 'students', 'approvals', 'announcements'], () => refresh())
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">
          Class Summary
        </h1>
        <p class="text-sm text-muted-foreground">
          Overview of monthly tuition, unpaid alerts, and class updates.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" class="pressable" as-child>
          <NuxtLink to="/admin/payments?tab=alerts">
            <Icon name="i-lucide-bell-ring" class="mr-2 size-4" />
            Unpaid Alerts
          </NuxtLink>
        </Button>
        <Button variant="outline" class="pressable" as-child>
          <NuxtLink to="/admin/payments">
            <Icon name="i-lucide-credit-card" class="mr-2 size-4" />
            Manage Payments
          </NuxtLink>
        </Button>
        <Button class="pressable" as-child>
          <NuxtLink to="/admin/announcements">
            <Icon name="i-lucide-megaphone" class="mr-2 size-4" />
            Post Announcement
          </NuxtLink>
        </Button>
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Failed to load summary</AlertTitle>
      <AlertDescription class="flex items-center justify-between gap-4">
        <span>{{ error.message }}</span>
        <Button size="sm" variant="outline" class="pressable" @click="refresh()">
          Retry
        </Button>
      </AlertDescription>
    </Alert>

    <div v-if="pending && !summary" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Card v-for="i in 3" :key="i">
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
      <Card class="transition-colors hover:border-foreground/20">
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Collected ({{ summary.currentMonth }})
          </CardTitle>
          <Icon name="i-lucide-wallet" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold tabular-nums">
            <MotionAnimatedNumber :value="summary.monthlyTotalPaid" currency />
            <span class="text-base font-normal text-muted-foreground">
              / <MotionAnimatedNumber :value="summary.monthlyTotalExpected" currency />
            </span>
          </div>
          <p class="text-xs text-muted-foreground tabular-nums">
            <MotionAnimatedNumber :value="summary.paidCount" /> paid ·
            <MotionAnimatedNumber :value="summary.partialCount" /> partial ·
            <MotionAnimatedNumber :value="summary.unpaidCount" /> unpaid
          </p>
          <MotionProgressBar
            :value="summary.monthlyTotalPaid"
            :max="summary.monthlyTotalExpected"
            class="mt-3"
          />
        </CardContent>
      </Card>

      <Card class="transition-colors hover:border-foreground/20">
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Unpaid & Partial Alerts
          </CardTitle>
          <Icon name="i-lucide-bell-ring" class="size-4 text-amber-500" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            <MotionAnimatedNumber :value="summary.alertCount" />
          </div>
          <p class="text-xs text-muted-foreground">
            <NuxtLink to="/admin/payments?tab=alerts" class="underline hover:text-foreground">
              <MotionAnimatedNumber :value="summary.monthlyTotalRemaining" currency /> remaining — view alerts
            </NuxtLink>
          </p>
        </CardContent>
      </Card>

      <Card class="transition-colors hover:border-foreground/20">
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Pending Approvals
          </CardTitle>
          <Icon name="i-lucide-user-check" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            <MotionAnimatedNumber :value="summary.pendingApprovals" />
          </div>
          <p class="text-xs text-muted-foreground">
            <NuxtLink to="/admin/approvals" class="underline hover:text-foreground">
              Review Telegram requests
            </NuxtLink>
          </p>
        </CardContent>
      </Card>
    </div>

    <Transition name="fade-swap" mode="out-in">
      <Card v-if="summary && summary.unpaidAlerts.length > 0" key="summary-alerts">
        <CardHeader class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle class="flex items-center gap-2 text-base">
              <Icon name="i-lucide-alert-circle" class="size-4 shrink-0 text-destructive" />
              <span>Students Who Haven't Paid in Full ({{ summary.currentMonth }})</span>
            </CardTitle>
            <CardDescription>
              Showing unpaid and partial balances for active students.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" class="pressable w-fit" as-child>
            <NuxtLink to="/admin/payments?tab=alerts">
              Manage in Alerts Tab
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
              <div>
                <span class="font-medium">{{ alert.fullName }}</span>
                <span v-if="alert.contact" class="ml-2 text-xs text-muted-foreground">{{ alert.contact }}</span>
              </div>
              <div class="flex items-center gap-3">
                <span class="text-xs text-muted-foreground tabular-nums">Paid ${{ alert.paidAmount }} / ${{ alert.amount }}</span>
                <Badge :variant="alert.status === 'partial' ? 'secondary' : 'destructive'" class="capitalize tabular-nums">
                  {{ alert.status }} · ${{ alert.remaining }} left
                </Badge>
              </div>
            </div>
          </TransitionGroup>
        </CardContent>
      </Card>

      <Card v-else-if="summary && summary.unpaidAlerts.length === 0" key="summary-all-paid">
        <CardContent class="flex flex-wrap items-center justify-between gap-4 py-5">
          <div class="flex items-center gap-3">
            <MotionStateIllustration name="all-paid" size="md" />
            <div>
              <p class="font-medium">
                All students paid for {{ summary.currentMonth }}
              </p>
              <p class="text-sm text-muted-foreground">
                Zero unpaid or partial balances remaining.
              </p>
            </div>
          </div>
          <Button size="sm" variant="outline" class="pressable" as-child>
            <NuxtLink to="/admin/payments">
              View Payments
            </NuxtLink>
          </Button>
        </CardContent>
      </Card>
    </Transition>

    <Card v-if="summary?.latestAnnouncement">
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

    <Card v-else-if="!pending || Boolean(summary)">
      <CardContent class="flex items-center justify-between gap-4 py-6">
        <p class="text-sm text-muted-foreground">
          No published announcements yet.
        </p>
        <Button variant="outline" size="sm" class="pressable shrink-0" as-child>
          <NuxtLink to="/admin/announcements">
            Create one
          </NuxtLink>
        </Button>
      </CardContent>
    </Card>
  </div>
</template>
