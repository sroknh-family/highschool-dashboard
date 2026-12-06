<script setup lang="ts">
const props = withDefaults(defineProps<{
  delay?: number
  as?: string
}>(), {
  delay: 0,
  as: 'div',
})

const styleObj = computed(() => (props.delay > 0 ? { animationDelay: `${props.delay}ms` } : undefined))
</script>

<template>
  <component :is="as" class="motion-reveal" :style="styleObj">
    <slot />
  </component>
</template>
