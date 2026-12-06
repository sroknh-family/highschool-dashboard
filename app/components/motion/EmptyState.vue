<script setup lang="ts">
import type { IllustrationName } from './StateIllustration.vue'

withDefaults(defineProps<{
  illustration: IllustrationName
  title?: string
  description: string
  size?: 'sm' | 'md' | 'lg'
  card?: boolean
}>(), {
  title: undefined,
  size: 'lg',
  card: false,
})
</script>

<template>
  <Card v-if="card">
    <CardContent class="flex flex-col items-center gap-3 py-10 text-center">
      <MotionStateIllustration :name="illustration" :size="size" />
      <div class="space-y-1">
        <p v-if="title" class="font-medium">
          {{ title }}
        </p>
        <p class="text-sm text-muted-foreground">
          {{ description }}
        </p>
      </div>
      <slot name="action" />
    </CardContent>
  </Card>
  <div v-else class="flex flex-col items-center gap-3 py-8 text-center">
    <MotionStateIllustration :name="illustration" :size="size" />
    <div class="space-y-1">
      <p v-if="title" class="font-medium">
        {{ title }}
      </p>
      <p class="text-sm text-muted-foreground">
        {{ description }}
      </p>
    </div>
    <slot name="action" />
  </div>
</template>
