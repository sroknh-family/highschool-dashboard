<script setup lang="ts">
import type { StudentSession } from '~/utils/studentSchedule'
import { toast } from 'vue-sonner'
import { offsetSchoolDate, schoolWeekday } from '~/utils/studentSchedule'

const props = defineProps<{
  today: string
  sessionsOn: (dates: string[]) => StudentSession[]
  schoolSessions?: StudentSession[]
  next?: { session: StudentSession, date: string } | null
}>()
const { s } = useStudentCopy()
const { locale } = useLocale()
const mode = ref<'day' | 'week'>('day')
const selected = ref(props.today)
const scheduleTransition = ref<'slide-left' | 'slide-right' | 'tab-swap'>('slide-left')

watch([selected, mode], ([newDate, newMode], [oldDate, oldMode]) => {
  if (newMode !== oldMode) {
    scheduleTransition.value = 'tab-swap'
    return
  }
  if (newDate !== oldDate) {
    scheduleTransition.value = newDate > oldDate ? 'slide-left' : 'slide-right'
  }
})
const weekStart = computed(() => offsetSchoolDate(selected.value, -((schoolWeekday(selected.value) + 6) % 7)))
const days = computed(() => Array.from({ length: 7 }, (_, index) => offsetSchoolDate(weekStart.value, index)))
const visible = computed(() => mode.value === 'week' ? days.value : [selected.value])
const sessionsByDate = computed(() => {
  const sessions = props.sessionsOn(visible.value)
  return new Map(visible.value.map(date => [date, sessions.filter(session => session.date === date)]))
})

function dateLabel(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locale.value === 'km' ? 'km-KH' : 'en-GB', { timeZone: 'UTC', ...options })
    .format(new Date(`${date}T00:00:00Z`))
}

function changeDate(direction: number) {
  selected.value = offsetSchoolDate(selected.value, direction * (mode.value === 'week' ? 7 : 1))
}

function saveReminder(session: StudentSession, date: string) {
  const stamp = (time: string) => new Date(`${date}T${time}:00+07:00`).toISOString().replace(/[-:]|\.\d{3}/g, '')
  const summary = (session.classroom?.subject || session.room || s('schoolSchedule')).replace(/[\\;,\r\n]/g, ' ')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Class Manager//Student Schedule//EN',
    'BEGIN:VEVENT',
    `UID:${session.id}-${date}@class-manager`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
    `DTSTART:${stamp(session.startTime)}`,
    `DTEND:${stamp(session.endTime)}`,
    `SUMMARY:${summary}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${summary}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }))
  const download = document.createElement('a')
  download.href = url
  download.download = `class-${date}.ics`
  document.body.appendChild(download)
  download.click()
  download.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  toast.info(s('calendarHelp'))
}
</script>

<template>
  <div class="student-surface space-y-4 p-3 sm:p-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-1">
        <Button variant="ghost" class="pressable size-11 p-0" :aria-label="s('previous')" @click="changeDate(-1)">
          <Icon name="i-lucide-chevron-left" class="size-4" />
        </Button>
        <Transition name="fade-swap" mode="out-in">
          <span :key="dateLabel(selected, { month: 'long', year: 'numeric' })" class="min-w-24 text-center text-sm font-semibold">{{ dateLabel(selected, { month: 'long', year: 'numeric' }) }}</span>
        </Transition>
        <Button variant="ghost" class="pressable size-11 p-0" :aria-label="s('following')" @click="changeDate(1)">
          <Icon name="i-lucide-chevron-right" class="size-4" />
        </Button>
      </div>
      <div class="flex items-center gap-1">
        <Button variant="ghost" class="motion-pill pressable min-h-11" @click="selected = today">
          {{ s('today') }}
        </Button>
        <Button v-for="option in (['day', 'week'] as const)" :key="option" :variant="mode === option ? 'secondary' : 'ghost'" class="motion-pill pressable min-h-11" :aria-pressed="mode === option" @click="mode = option">
          {{ s(option) }}
        </Button>
      </div>
    </div>
    <div class="grid grid-cols-7 gap-1 border-y py-2">
      <button
        v-for="date in days"
        :key="date"
        type="button"
        :aria-label="dateLabel(date, { dateStyle: 'full' })"
        :aria-pressed="selected === date"
        :aria-current="date === today ? 'date' : undefined"
        class="motion-pill pressable grid min-h-12 min-w-0 place-content-center gap-0.5 rounded-lg text-center hover:bg-accent"
        :class="selected === date ? 'bg-accent font-semibold text-accent-foreground' : 'text-muted-foreground'"
        @click="selected = date; mode = 'day'"
      >
        <span class="text-[11px]">{{ dateLabel(date, { weekday: 'narrow' }) }}</span>
        <span class="text-sm">{{ dateLabel(date, { day: 'numeric' }) }}</span>
      </button>
    </div>
    <Transition :name="scheduleTransition" mode="out-in">
      <div :key="`${mode}-${visible.join(',')}`" class="space-y-4">
        <div v-for="date in visible" :key="date" class="space-y-1">
          <h3 class="text-sm font-semibold">
            {{ dateLabel(date, { weekday: 'long', month: 'short', day: 'numeric' }) }}
          </h3>
          <TransitionGroup v-if="sessionsByDate.get(date)?.length" name="list" tag="div" class="relative divide-y">
            <StudentSessionRow v-for="session in sessionsByDate.get(date)" :key="session.id" :session="session" :next="next?.session.id === session.id && next.date === date">
              <Button v-if="date >= today" variant="ghost" class="pressable size-11 shrink-0 p-0" :aria-label="s('calendar')" :title="s('calendar')" @click="saveReminder(session, date)">
                <Icon name="i-lucide-calendar-plus" class="size-4" />
              </Button>
            </StudentSessionRow>
          </TransitionGroup>
          <p v-else class="py-2 text-sm text-muted-foreground">
            {{ date === today ? s('noToday') : s('noClassesOnDay') }}
          </p>
          <details v-if="schoolSessions?.some(item => item.day === schoolWeekday(date))" class="border-t pt-2">
            <summary class="motion-row cursor-pointer rounded-md px-1.5 py-2 text-sm font-medium">
              {{ s('schoolSchedule') }}
            </summary>
            <TransitionGroup name="list" tag="div" class="relative divide-y">
              <StudentSessionRow v-for="session in schoolSessions.filter(item => item.day === schoolWeekday(date))" :key="session.id" :session="session" />
            </TransitionGroup>
          </details>
        </div>
      </div>
    </Transition>
    <p class="text-xs text-muted-foreground">
      {{ s('timezone') }}
    </p>
  </div>
</template>
