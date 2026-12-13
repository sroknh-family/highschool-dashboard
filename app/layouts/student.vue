<script setup lang="ts">
/**
 * student layout – minimal header with real logout, bilingual/currency controls, and background auth sync.
 */
const { user, refresh, logout } = useAuth()
const { settings, refreshSettings } = useSchoolSettings()
const { t } = useLocale()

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
  if (user.value.role === 'admin') {
    await navigateTo('/admin')
  }
})
</script>

<template>
  <div class="min-h-svh flex flex-col bg-background">
    <header class="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
      <div class="mx-auto flex h-14 max-w-2xl items-center justify-between gap-2 px-4">
        <NuxtLink to="/student" class="flex min-w-0 items-center gap-2 font-semibold">
          <img
            v-if="settings.logo_url"
            :src="settings.logo_url"
            alt="School logo"
            class="size-7 shrink-0 rounded-md object-cover border"
          >
          <Icon v-else name="i-lucide-graduation-cap" class="size-5 shrink-0 text-primary" />
          <span class="truncate">{{ settings.school_name || t('brand.studentPortal') }}</span>
        </NuxtLink>

        <div class="flex shrink-0 items-center gap-2">
          <LayoutHeaderControls />
          <Button
            variant="outline"
            size="sm"
            class="pressable min-h-9 px-3"
            @click="logout"
          >
            <Icon name="i-lucide-log-out" class="size-4 sm:mr-1.5" />
            <span class="hidden sm:inline">{{ t('common.logout') }}</span>
          </Button>
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-2xl flex-1 p-4 pb-10">
      <slot />
    </main>
  </div>
</template>
