<script setup lang="ts" generic="T extends string = string">
export interface FilterPillOption<V extends string = string> {
  value: V
  label: string
}

defineProps<{
  modelValue: T
  options: readonly FilterPillOption<T>[]
  buttonClass?: string
}>()

defineEmits<{
  'update:modelValue': [value: T]
}>()
</script>

<template>
  <div class="flex flex-wrap gap-1.5">
    <Button
      v-for="opt in options"
      :key="opt.value"
      size="sm"
      class="pressable motion-pill"
      :class="buttonClass"
      :variant="modelValue === opt.value ? 'default' : 'outline'"
      @click="$emit('update:modelValue', opt.value)"
    >
      {{ opt.label }}
    </Button>
  </div>
</template>
