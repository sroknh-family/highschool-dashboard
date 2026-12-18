<script setup lang="ts">
withDefaults(defineProps<{
  name?: 'tab-swap' | 'fade-swap' | 'slide-left' | 'slide-right'
}>(), {
  name: 'tab-swap',
})
</script>

<template>
  <Transition :name="name" mode="out-in">
    <slot />
  </Transition>
</template>
