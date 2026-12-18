<script setup lang="ts">
const route = useRoute()

const breadcrumbs = computed(() => {
  const segments = route.path.split('/').filter(Boolean)
  if (segments.length === 0)
    return [{ title: 'Home', href: '/' }]

  return [
    { title: 'Home', href: '/' },
    ...segments.map((segment, index) => {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment)
      const title = isUuid && segments[index - 1] === 'students'
        ? 'Student Detail'
        : segment
            .replace(/-/g, ' ')
            .split(' ')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
            .join(' ')
      return {
        title,
        href: `/${segments.slice(0, index + 1).join('/')}`,
      }
    }),
  ]
})
</script>

<template>
  <header class="sticky top-0 z-10 flex h-(--header-height) shrink-0 items-center gap-4 border-b bg-background px-4 md:static md:rounded-tl-xl md:rounded-tr-xl md:px-6">
    <div class="flex h-4 min-w-0 flex-1 items-center gap-4">
      <SidebarTrigger class="pressable" />
      <Separator orientation="vertical" />
      <Transition name="fade-swap" mode="out-in">
        <BaseBreadcrumbCustom :key="route.path" :links="breadcrumbs" />
      </Transition>
    </div>
    <div class="ml-auto shrink-0">
      <slot />
    </div>
  </header>
</template>
