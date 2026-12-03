<script setup lang="ts">
definePageMeta({
  middleware: 'auth',
})

interface SummaryResponse {
  todayDate: string
  hasSessionToday: boolean
  presentCount: number
  lateCount: number
  absentCount: number
  totalActiveStudents: number
  unpaidCount: number
  unpaidMonth: string
  monthlyTotalPaid: number
  pendingApprovals: number
  latestAnnouncement: {
    id: string
    title: string
    body: string
    pinned: boolean
    created_at: string
  } | null
}

const { data: summary, pending, error, refresh } = await useFetch<SummaryResponse>('/api/admin/summary')

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">
          Class Summary
        </h1>
        <p class="text-sm text-muted-foreground">
          Overview of today's attendance, monthly fees, and class updates.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" as-child>
          <NuxtLink to="/admin/attendance">
            <Icon name="i-lucide-calendar-check-2" class="mr-2 size-4" />
            Take Attendance
          </NuxtLink>
        </Button>
        <Button as-child>
          <NuxtLink to="/admin/announcements">
            <Icon name="i-lucide-megaphone" class="mr-2 size-4" />
            Post Announcement
          </NuxtLink>
        </Button>
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <AlertTitle>Failed to load summary</AlertTitle>
      <AlertDescription class="flex items-center justify-between gap-4">
        <span>{{ error.message }}</span>
        <Button size="sm" variant="outline" @click="refresh()">
          Retry
        </Button>
      </AlertDescription>
    </Alert>

    <div v-if="pending" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
      <Card>
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Present Today
          </CardTitle>
          <Icon name="i-lucide-users" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            {{ summary.presentCount + summary.lateCount }} / {{ summary.totalActiveStudents }}
          </div>
          <p class="text-xs text-muted-foreground">
            <template v-if="summary.hasSessionToday">
              {{ summary.presentCount }} present · {{ summary.lateCount }} late · {{ summary.absentCount }} absent
            </template>
            <template v-else>
              No attendance saved yet for {{ summary.todayDate }}
            </template>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Unpaid This Month
          </CardTitle>
          <Icon name="i-lucide-credit-card" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            {{ summary.unpaidCount }}
          </div>
          <p class="text-xs text-muted-foreground">
            Active students unpaid for {{ summary.unpaidMonth }} (${{ summary.monthlyTotalPaid }} collected)
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader class="flex flex-row items-center justify-between pb-2">
          <CardTitle class="text-sm font-medium">
            Pending Approvals
          </CardTitle>
          <Icon name="i-lucide-user-check" class="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div class="text-2xl font-bold">
            {{ summary.pendingApprovals }}
          </div>
          <p class="text-xs text-muted-foreground">
            <NuxtLink to="/admin/approvals" class="underline hover:text-foreground">
              Review Telegram requests
            </NuxtLink>
          </p>
        </CardContent>
      </Card>
    </div>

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
        <Button variant="ghost" size="sm" as-child>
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

    <Card v-else-if="!pending">
      <CardContent class="flex items-center justify-between py-6">
        <p class="text-sm text-muted-foreground">
          No published announcements yet.
        </p>
        <Button variant="outline" size="sm" as-child>
          <NuxtLink to="/admin/announcements">
            Create one
          </NuxtLink>
        </Button>
      </CardContent>
    </Card>
  </div>
</template>
