<script setup lang="ts">
import type { DateRange } from 'reka-ui'
import { DateFormatter, getLocalTimeZone, today } from '@internationalized/date'
import { Calendar as CalendarIcon } from 'lucide-vue-next'
import { cn } from '@/lib/utils'

const df = new DateFormatter('en-US', {
  dateStyle: 'medium',
})

const endDate = today(getLocalTimeZone())
const modelValue = defineModel<DateRange>({
  default: () => ({
    start: today(getLocalTimeZone()).subtract({ days: 30 }),
    end: today(getLocalTimeZone()),
  }),
})

const rangeLabel = computed(() => {
  if (!modelValue.value?.start)
    return 'Pick a date'
  const startStr = df.format(modelValue.value.start.toDate(getLocalTimeZone()))
  if (modelValue.value.end)
    return `${startStr} - ${df.format(modelValue.value.end.toDate(getLocalTimeZone()))}`
  return startStr
})
</script>

<template>
  <div :class="cn('grid gap-2', $attrs.class ?? '')">
    <Popover>
      <PopoverTrigger as-child>
        <Button
          id="date"
          variant="outline"
          :class="cn(
            'motion-pill pressable group justify-start text-left font-normal',
            !modelValue?.start && 'text-muted-foreground',
          )"
        >
          <CalendarIcon class="mr-2 h-4 w-4 motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105" />

          <Transition name="fade-swap" mode="out-in">
            <span :key="rangeLabel" class="truncate">
              {{ rangeLabel }}
            </span>
          </Transition>
        </Button>
      </PopoverTrigger>
      <PopoverContent class="w-auto p-0" align="end">
        <RangeCalendar
          v-model="modelValue"
          weekday-format="short"
          :number-of-months="2"
          initial-focus
          :placeholder="modelValue?.start ?? endDate"
          @update:start-value="(startDate: any) => { if (modelValue) modelValue.start = startDate }"
        />
      </PopoverContent>
    </Popover>
  </div>
</template>
