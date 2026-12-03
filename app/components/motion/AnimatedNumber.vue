<script setup lang="ts">
import type { Format } from '@number-flow/vue'
import NumberFlow from '@number-flow/vue'

const props = withDefaults(defineProps<{
  value: number
  currency?: boolean
  prefix?: string
  suffix?: string
}>(), {
  currency: false,
  prefix: '',
  suffix: '',
})

const safeValue = computed(() => (Number.isFinite(props.value) ? props.value : 0))

const resolvedPrefix = computed(() => (props.currency ? '$' : props.prefix))

const format = computed<Format>(() => ({
  maximumFractionDigits: 2,
  minimumFractionDigits: Number.isInteger(safeValue.value) ? 0 : 2,
}))

const formattedFallback = computed(() => {
  const num = new Intl.NumberFormat('en-US', format.value).format(safeValue.value)
  return `${resolvedPrefix.value}${num}${props.suffix}`
})
</script>

<template>
  <ClientOnly>
    <NumberFlow
      :value="safeValue"
      :prefix="resolvedPrefix"
      :suffix="props.suffix"
      :format="format"
      :respect-motion-preference="true"
      class="tabular-nums"
    />
    <template #fallback>
      <span class="tabular-nums">{{ formattedFallback }}</span>
    </template>
  </ClientOnly>
</template>
