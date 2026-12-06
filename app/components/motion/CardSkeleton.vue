<script setup lang="ts">
withDefaults(defineProps<{
  count?: number
  lines?: number
  gridClass?: string
}>(), {
  count: 3,
  lines: 2,
  gridClass: 'flex flex-col gap-3',
})
</script>

<template>
  <div :class="gridClass">
    <Card v-for="i in count" :key="i">
      <CardContent class="space-y-3 p-4">
        <div class="flex items-center justify-between gap-3">
          <Skeleton class="h-5 w-36" />
          <Skeleton class="h-5 w-16 rounded-full" />
        </div>
        <div class="space-y-2">
          <Skeleton
            v-for="line in lines"
            :key="line"
            class="h-3.5"
            :class="line === lines ? 'w-2/3' : 'w-full'"
          />
        </div>
        <div class="flex gap-2 pt-1">
          <Skeleton class="h-8 flex-1" />
          <Skeleton class="h-8 w-20" />
        </div>
      </CardContent>
    </Card>
  </div>
</template>
