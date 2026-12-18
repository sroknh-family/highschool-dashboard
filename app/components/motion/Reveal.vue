<script setup lang="ts">
const props = withDefaults(defineProps<{
  delay?: number
  as?: string
  variant?: 'up' | 'fade' | 'scale'
}>(), {
  delay: 0,
  as: 'div',
  variant: 'up',
})

const styleObj = computed(() => (props.delay > 0 ? { animationDelay: `${props.delay}ms` } : undefined))
const revealClass = computed(() => {
  if (props.variant === 'fade')
    return 'motion-reveal-fade'
  if (props.variant === 'scale')
    return 'motion-reveal-scale'
  return 'motion-reveal'
})
</script>

<template>
  <component :is="as" :class="revealClass" :style="styleObj">
    <slot />
  </component>
</template>
