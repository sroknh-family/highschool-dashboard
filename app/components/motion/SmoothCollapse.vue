<script setup lang="ts">
withDefaults(defineProps<{
  open?: boolean
}>(), {
  open: false,
})
</script>

<template>
  <div class="collapse-grid" :data-open="open ? 'true' : 'false'">
    <div>
      <slot />
    </div>
  </div>
</template>
