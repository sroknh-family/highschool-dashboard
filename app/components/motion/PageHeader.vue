<script setup lang="ts">
defineProps<{
  title: string
  description?: string
}>()
</script>

<template>
  <MotionReveal class="flex flex-wrap items-center justify-between gap-4">
    <div class="flex items-center gap-3">
      <slot name="leading" />
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-2xl font-bold tracking-tight">
            {{ title }}
          </h1>
          <slot name="badge" />
        </div>
        <p v-if="description || $slots.description" class="text-sm text-muted-foreground">
          <slot name="description">
            {{ description }}
          </slot>
        </p>
      </div>
    </div>
    <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2">
      <slot name="actions" />
    </div>
  </MotionReveal>
</template>
