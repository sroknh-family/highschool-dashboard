<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  value?: number
  currency?: boolean
  icon?: string
  iconClass?: string
  delay?: number
  progressValue?: number
  progressMax?: number
  progressTone?: 'primary' | 'emerald' | 'amber' | 'destructive'
}>(), {
  value: 0,
  currency: false,
  icon: undefined,
  iconClass: 'text-muted-foreground',
  delay: 0,
  progressValue: undefined,
  progressMax: undefined,
  progressTone: 'emerald',
})
</script>

<template>
  <MotionReveal :delay="delay">
    <Card class="motion-card h-full">
      <CardHeader class="flex flex-row items-center justify-between pb-2">
        <CardTitle class="text-sm font-medium">
          {{ title }}
        </CardTitle>
        <Icon v-if="icon" :name="icon" class="size-4" :class="iconClass" />
      </CardHeader>
      <CardContent>
        <div class="text-2xl font-bold tabular-nums">
          <slot name="value">
            <MotionAnimatedNumber :value="value" :currency="currency" />
          </slot>
        </div>
        <div v-if="$slots.subtitle" class="text-xs text-muted-foreground tabular-nums">
          <slot name="subtitle" />
        </div>
        <MotionProgressBar
          v-if="progressValue !== undefined && progressMax !== undefined"
          :value="progressValue"
          :max="progressMax"
          :tone="progressTone"
          class="mt-3"
        />
      </CardContent>
    </Card>
  </MotionReveal>
</template>
