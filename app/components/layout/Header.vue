<script setup lang="ts">
const route = useRoute()

const breadcrumbs = computed(() => {
  const segments = route.path.split('/').filter(Boolean)
  if (segments.length === 0)
    return [{ title: 'Home', href: '/' }]

  return [
    { title: 'Home', href: '/' },
    ...segments.map((segment, index) => {
      const title = segment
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
  <header class="sticky top-0 z-10 flex h-(--header-height) items-center gap-4 border-b bg-background px-4 md:top-2 md:rounded-tl-xl md:rounded-tr-xl md:px-6">
    <div class="flex h-4 min-w-0 flex-1 items-center gap-4">
      <SidebarTrigger />
      <Separator orientation="vertical" />
      <Breadcrumb>
        <BreadcrumbList>
          <template v-for="(crumb, index) in breadcrumbs" :key="crumb.href">
            <BreadcrumbItem>
              <BreadcrumbLink v-if="index < breadcrumbs.length - 1" as-child>
                <NuxtLink :to="crumb.href">
                  {{ crumb.title }}
                </NuxtLink>
              </BreadcrumbLink>
              <BreadcrumbPage v-else>
                {{ crumb.title }}
              </BreadcrumbPage>
            </BreadcrumbItem>
            <BreadcrumbSeparator v-if="index < breadcrumbs.length - 1">
              <Icon name="i-lucide-chevron-right" mode="svg" />
            </BreadcrumbSeparator>
          </template>
        </BreadcrumbList>
      </Breadcrumb>
    </div>
    <div class="ml-auto shrink-0">
      <slot />
    </div>
  </header>
</template>
