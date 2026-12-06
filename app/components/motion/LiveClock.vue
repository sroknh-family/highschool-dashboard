<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import { getLocalTimeZone, today } from '@internationalized/date'

const hmsText = ref('--:--:--')
const dateTextShort = ref('')
const dateTextFull = ref('')
const selectedDate = shallowRef<DateValue | undefined>(undefined)

let timerId: number | undefined
let lastDateKey = ''

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function updateClock() {
  const now = new Date()
  const dateKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`
  if (dateKey !== lastDateKey) {
    lastDateKey = dateKey
    dateTextShort.value = now.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    })
    dateTextFull.value = now.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  hmsText.value = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`
}

function scheduleNextSecond() {
  stopTimer()
  if (document.hidden)
    return
  const delay = Math.max(50, 1000 - (Date.now() % 1000))
  timerId = window.setTimeout(() => {
    updateClock()
    scheduleNextSecond()
  }, delay)
}

function startTimer() {
  updateClock()
  scheduleNextSecond()
}

function stopTimer() {
  if (timerId !== undefined) {
    window.clearTimeout(timerId)
    timerId = undefined
  }
}

function handleVisibilityChange() {
  if (document.hidden) {
    stopTimer()
  }
  else {
    startTimer()
  }
}

function getTodayDate(): DateValue {
  try {
    return today(getLocalTimeZone())
  }
  catch {
    return today('UTC')
  }
}

function jumpToToday() {
  selectedDate.value = getTodayDate()
}

onMounted(() => {
  selectedDate.value = getTodayDate()
  startTimer()
  document.addEventListener('visibilitychange', handleVisibilityChange)
})

onBeforeUnmount(() => {
  stopTimer()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})
</script>

<template>
  <ClientOnly>
    <Popover>
      <PopoverTrigger as-child>
        <button
          type="button"
          class="pressable inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-border/80 bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent/60"
          title="Open calendar"
        >
          <Icon name="i-lucide-calendar" class="size-3.5 shrink-0 text-muted-foreground" />
          <span class="sm:hidden">{{ dateTextShort }}</span>
          <span class="hidden sm:inline">{{ dateTextFull }}</span>
          <span class="h-3.5 w-px bg-border" aria-hidden="true" />
          <span class="font-mono tabular-nums tracking-tight">{{ hmsText }}</span>
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" class="w-auto p-0">
        <Calendar v-if="selectedDate" v-model="selectedDate" weekday-format="short" />
        <div class="flex items-center justify-between border-t px-3 py-2 text-xs">
          <span class="text-muted-foreground">{{ dateTextFull }}</span>
          <Button variant="ghost" size="sm" class="pressable h-7 px-2 text-xs" @click="jumpToToday">
            Today
          </Button>
        </div>
      </PopoverContent>
    </Popover>

    <template #fallback>
      <div class="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-border/80 bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">
        <Icon name="i-lucide-calendar" class="size-3.5 shrink-0" />
        <span class="font-mono tabular-nums">--:--:--</span>
      </div>
    </template>
  </ClientOnly>
</template>
