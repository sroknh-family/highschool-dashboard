<script setup lang="ts">
import type { DateValue } from '@internationalized/date'
import { getLocalTimeZone, today } from '@internationalized/date'

const hmsEl = ref<HTMLElement | null>(null)
const msEl = ref<HTMLElement | null>(null)
const dateTextShort = ref('')
const dateTextFull = ref('')
const selectedDate = ref(today(getLocalTimeZone())) as Ref<DateValue>

let rafId: number | undefined
let lastDateKey = ''

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

function pad3(n: number): string {
  if (n < 10)
    return `00${n}`
  if (n < 100)
    return `0${n}`
  return `${n}`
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

  if (hmsEl.value) {
    hmsEl.value.textContent = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`
  }
  if (msEl.value) {
    msEl.value.textContent = `.${pad3(now.getMilliseconds())}`
  }
}

function tick() {
  updateClock()
  if (!document.hidden) {
    rafId = requestAnimationFrame(tick)
  }
  else {
    rafId = undefined
  }
}

function startLoop() {
  if (rafId !== undefined)
    return
  updateClock()
  if (!document.hidden) {
    rafId = requestAnimationFrame(tick)
  }
}

function stopLoop() {
  if (rafId !== undefined) {
    cancelAnimationFrame(rafId)
    rafId = undefined
  }
}

function handleVisibilityChange() {
  if (document.hidden) {
    stopLoop()
  }
  else {
    startLoop()
  }
}

function jumpToToday() {
  selectedDate.value = today(getLocalTimeZone())
}

onMounted(() => {
  startLoop()
  document.addEventListener('visibilitychange', handleVisibilityChange)
})

onBeforeUnmount(() => {
  stopLoop()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})
</script>

<template>
  <ClientOnly>
    <Popover>
      <PopoverTrigger as-child>
        <button
          type="button"
          class="pressable inline-flex items-center gap-2 rounded-md border border-border/80 bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent/60"
          title="Open calendar"
        >
          <Icon name="i-lucide-calendar" class="size-3.5 shrink-0 text-muted-foreground" />
          <span class="sm:hidden">{{ dateTextShort }}</span>
          <span class="hidden sm:inline">{{ dateTextFull }}</span>
          <span class="h-3.5 w-px bg-border" aria-hidden="true" />
          <span class="inline-flex items-baseline font-mono tabular-nums tracking-tight">
            <span ref="hmsEl">--:--:--</span>
            <span ref="msEl" class="text-[11px] text-muted-foreground">.000</span>
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" class="w-auto p-0">
        <Calendar v-model="selectedDate" weekday-format="short" />
        <div class="flex items-center justify-between border-t px-3 py-2 text-xs">
          <span class="text-muted-foreground">{{ dateTextFull }}</span>
          <Button variant="ghost" size="sm" class="pressable h-7 px-2 text-xs" @click="jumpToToday">
            Today
          </Button>
        </div>
      </PopoverContent>
    </Popover>

    <template #fallback>
      <div class="inline-flex items-center gap-2 rounded-md border border-border/80 bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">
        <Icon name="i-lucide-calendar" class="size-3.5 shrink-0" />
        <span class="font-mono tabular-nums">--:--:--.000</span>
      </div>
    </template>
  </ClientOnly>
</template>
