<script setup lang="ts">
/**
 * student layout – minimal header with real logout and background auth sync.
 */
const { user, refresh, logout } = useAuth()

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
    <header class="sticky top-0 z-10 border-b bg-background">
      <div class="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
        <NuxtLink to="/student" class="flex items-center gap-2 font-semibold">
          <Icon name="i-lucide-graduation-cap" class="size-5 text-primary" />
          <span>Class Portal</span>
        </NuxtLink>

        <div class="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            class="pressable min-h-10 px-4"
            @click="logout"
          >
            <Icon name="i-lucide-log-out" class="mr-2 size-4" />
            Log out
          </Button>
        </div>
      </div>
    </header>

    <main class="mx-auto w-full max-w-2xl flex-1 p-4 pb-10">
      <slot />
    </main>
  </div>
</template>
