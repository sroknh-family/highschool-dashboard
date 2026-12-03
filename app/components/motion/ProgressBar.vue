<script setup lang="ts">
const props = withDefaults(defineProps<{
  value: number
  max: number
  tone?: 'primary' | 'emerald' | 'amber' | 'destructive'
  label?: string
}>(), {
  tone: 'emerald',
  label: undefined,
})

const ratio = computed(() => {
  if (!Number.isFinite(props.max) || props.max <= 0)
    return 0
  if (!Number.isFinite(props.value) || props.value <= 0)
    return 0
  return Math.min(1, Math.max(0, props.value / props.max))
})

const percent = computed(() => Math.round(ratio.value * 100))

const fillClass = computed(() => {
  switch (props.tone) {
    case 'primary':
      return 'bg-primary'
    case 'amber':
      return 'bg-amber-500'
    case 'destructive':
      return 'bg-destructive'
    case 'emerald':
    default:
      return 'bg-emerald-500'
  }
})
</script>

<template>
  <div class="w-full space-y-1">
    <div v-if="label" class="flex items-center justify-between text-xs text-muted-foreground">
      <span>{{ label }}</span>
      <span class="tabular-nums">{{ percent }}%</span>
    </div>
    <div
      role="progressbar"
      :aria-valuenow="percent"
      aria-valuemin="0"
      aria-valuemax="100"
      class="h-1.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        class="h-full w-full origin-left rounded-full transition-transform duration-300 ease-out"
        :class="fillClass"
        :style="{ transform: `scaleX(${ratio})` }"
      />
    </div>
  </div>
</template>
