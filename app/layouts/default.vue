<script setup lang="ts">
import type { AdminSummaryDTO } from '#shared/types/domain'
import { toast } from 'vue-sonner'

const { user, refresh } = useAuth()
const { refreshSettings } = useSchoolSettings()
const { formatMoney } = useFormatters()
const route = useRoute()
const router = useRouter()
const nuxtApp = useNuxtApp()
const summaryPayload = useNuxtData<AdminSummaryDTO>('admin-summary')
const mainScrollEl = ref<HTMLElement | null>(null)

useKeyChord('g', 'h', () => {
  void router.push('/admin')
})

let summaryRefreshTimer: ReturnType<typeof setTimeout> | undefined
let summaryBaselineSet = false
let lastPendingApprovals = 0
let lastRecentPaymentKey: string | null = null

function recordSummaryBaseline(next: AdminSummaryDTO) {
  summaryBaselineSet = true
  lastPendingApprovals = next.pendingApprovals
  const top = next.recentPayments[0]
  lastRecentPaymentKey = top ? `${top.paymentId}:${top.paidAt}` : null
}

async function fetchAdminSummarySafe(notifyOnRemoteDelta = false) {
  try {
    const next = await $fetch<AdminSummaryDTO>('/api/admin/summary')
    nuxtApp.payload.data['admin-summary'] = next
    summaryPayload.data.value = next

    if (!summaryBaselineSet) {
      recordSummaryBaseline(next)
      return
    }

    if (notifyOnRemoteDelta && !wasRecentLocalMutation(3_000)) {
      if (next.pendingApprovals > lastPendingApprovals) {
        toast.info('New approval request received', {
          action: {
            label: 'Review',
            onClick: () => navigateTo('/admin/approvals'),
          },
        })
      }

      const top = next.recentPayments[0]
      const topKey = top ? `${top.paymentId}:${top.paidAt}` : null
      if (top && topKey && topKey !== lastRecentPaymentKey) {
        toast.success(`Payment received: ${top.fullName} (${formatMoney(top.amountPaid, top.currency)})`, {
          action: {
            label: 'Open',
            onClick: () => navigateTo('/admin/payments'),
          },
        })
      }
    }

    recordSummaryBaseline(next)
  }
  catch {
    // Non-fatal background sync error
  }
}

function scheduleSummarySync() {
  if (summaryRefreshTimer)
    clearTimeout(summaryRefreshTimer)
  summaryRefreshTimer = setTimeout(() => {
    void fetchAdminSummarySafe(true)
  }, 150)
}

watch(() => summaryPayload.data.value, (val) => {
  if (val && !summaryBaselineSet) {
    recordSummaryBaseline(val)
  }
}, { immediate: true })

watch(() => route.path, () => {
  if (!route.hash && mainScrollEl.value) {
    mainScrollEl.value.scrollTop = 0
  }
})

onMounted(() => {
  void refreshSettings()
  if (!summaryPayload.data.value) {
    void fetchAdminSummarySafe(false)
  }
})

onBeforeUnmount(() => {
  if (summaryRefreshTimer)
    clearTimeout(summaryRefreshTimer)
})

useLiveTopics(['settings'], () => {
  void refreshSettings(true)
})

useLiveTopics(
  ['approvals', 'payments', 'students', 'classes', 'announcements', 'documents', 'schedule', 'settings'],
  scheduleSummarySync,
  { includeLocal: true },
)

useLiveAuthChanged(async () => {
  await refresh()
  if (!user.value) {
    await navigateTo('/login')
    return
  }
  if (user.value.status === 'rejected') {
    await navigateTo('/403')
    return
  }
  if (user.value.status === 'pending') {
    await navigateTo('/pending')
    return
  }
  if (user.value.role !== 'admin') {
    await navigateTo('/student')
  }
})
</script>

<template>
  <SidebarProvider class="overflow-x-clip md:h-svh md:overflow-hidden">
    <LayoutAppSidebar />
    <SidebarInset class="min-w-0 overflow-x-clip md:min-h-0 md:overflow-hidden">
      <LayoutHeader>
        <div class="flex items-center gap-2">
          <MotionLiveClock class="hidden sm:flex" />
          <LayoutHeaderControls />
        </div>
      </LayoutHeader>
      <div class="relative flex min-w-0 flex-1 flex-col overflow-hidden md:min-h-0">
        <div
          ref="mainScrollEl"
          class="no-scrollbar flex min-w-0 flex-1 flex-col overflow-x-clip md:min-h-0 md:overflow-y-auto md:overscroll-contain"
        >
          <div class="@container/main min-w-0 grow overflow-x-clip p-4 lg:p-6">
            <slot />
          </div>
        </div>
        <LayoutFloatingScrollbar :target="mainScrollEl" />
      </div>
    </SidebarInset>
  </SidebarProvider>
</template>
