<script setup lang="ts">
const { status } = useLiveStatus()

const badge = computed(() => {
  switch (status.value) {
    case 'live':
      return {
        label: 'Live',
        dotClass: 'bg-emerald-500 animate-pulse',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        wrapClass: 'border-emerald-500/30 bg-emerald-500/10',
      }
    case 'offline':
      return {
        label: 'Offline',
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-400',
        wrapClass: 'border-amber-500/30 bg-amber-500/10',
      }
    case 'paused':
      return {
        label: 'Paused',
        dotClass: 'bg-muted-foreground/50',
        textClass: 'text-muted-foreground',
        wrapClass: 'border-border bg-muted/40',
      }
    case 'connecting':
    default:
      return {
        label: 'Syncing',
        dotClass: 'bg-muted-foreground/60 animate-pulse',
        textClass: 'text-muted-foreground',
        wrapClass: 'border-border bg-muted/40',
      }
  }
})
</script>

<template>
  <ClientOnly>
    <div
      class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium"
      :class="[badge.wrapClass, badge.textClass]"
      title="Automatic live sync status"
    >
      <span class="size-1.5 rounded-full" :class="badge.dotClass" />
      <span>{{ badge.label }}</span>
    </div>
    <template #fallback>
      <div class="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
        <span class="size-1.5 rounded-full bg-muted-foreground/60" />
        <span>Syncing</span>
      </div>
    </template>
  </ClientOnly>
</template>
