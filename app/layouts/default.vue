<script setup lang="ts">
const { user, refresh } = useAuth()
const { refreshSettings } = useSchoolSettings()

onMounted(() => {
  void refreshSettings()
})

useLiveTopics(['settings'], () => {
  void refreshSettings(true)
})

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
  <SidebarProvider>
    <LayoutAppSidebar />
    <SidebarInset class="min-w-0 overflow-x-clip">
      <LayoutHeader>
        <div class="flex items-center gap-2">
          <MotionLiveClock class="hidden sm:flex" />
          <LayoutHeaderControls />
        </div>
      </LayoutHeader>
      <div class="flex min-w-0 flex-1 flex-col">
        <div class="@container/main min-w-0 grow p-4 lg:p-6">
          <slot />
        </div>
      </div>
    </SidebarInset>
  </SidebarProvider>
</template>
