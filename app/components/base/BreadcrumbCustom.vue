<script setup lang="ts">
interface Links {
  title: string
  href: string
}
withDefaults(defineProps<{
  links: Links[]
  separator?: string
}>(), {
  separator: 'i-lucide-chevron-right',
})
</script>

<template>
  <Breadcrumb>
    <BreadcrumbList>
      <template v-for="(link, index) in links" :key="`${link.href}-${index}`">
        <BreadcrumbItem>
          <BreadcrumbLink v-if="index !== links.length - 1" as-child>
            <NuxtLink :to="link.href" class="motion-pill pressable inline-flex items-center rounded px-1 py-0.5 hover:bg-muted/60">
              {{ link.title }}
            </NuxtLink>
          </BreadcrumbLink>
          <Transition v-else name="fade-swap" mode="out-in">
            <BreadcrumbPage :key="link.title">
              {{ link.title }}
            </BreadcrumbPage>
          </Transition>
        </BreadcrumbItem>
        <BreadcrumbSeparator v-if="index < links.length - 1">
          <Icon :name="separator" mode="svg" class="opacity-70" />
        </BreadcrumbSeparator>
      </template>
    </BreadcrumbList>
  </Breadcrumb>
</template>

<style scoped>

</style>
