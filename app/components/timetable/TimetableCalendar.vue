<script setup lang="ts">
import type { TimetableColor, TimetableOccurrence } from '#shared/types/domain'
import type { CalendarOptions, DateSelectArg, DayHeaderContentArg, EventClickArg, EventDropArg, EventInput } from '@fullcalendar/core'
import type { EventResizeDoneArg } from '@fullcalendar/interaction'
import type { TimetableViewMode } from '~/composables/useTimetable'
import { formatClockTime } from '#shared/utils/classSchedule'
import { minutesToTime, snapMinutesTo15, timeToMinutes, toLocalIsoDate } from '#shared/utils/timetable'
import kmLocale from '@fullcalendar/core/locales/km'
import interactionPlugin from '@fullcalendar/interaction'
import timeGridPlugin from '@fullcalendar/timegrid'
import FullCalendar from '@fullcalendar/vue3'

const props = withDefaults(defineProps<{
  occurrences: TimetableOccurrence[]
  selectedDate: string
  view: TimetableViewMode
  readonly?: boolean
  showUnpaidBadges?: boolean
  fillHeight?: boolean
}>(), {
  readonly: false,
  showUnpaidBadges: true,
  fillHeight: true,
})

const emit = defineEmits<{
  slotSelect: [payload: { date: string, startTime: string, endTime: string }]
  eventClick: [occurrence: TimetableOccurrence]
  eventMove: [payload: { occurrence: TimetableOccurrence, newDate: string, newStartTime: string, newEndTime: string, revert: () => void }]
  eventResize: [payload: { occurrence: TimetableOccurrence, newDate: string, newStartTime: string, newEndTime: string, revert: () => void }]
}>()

const { t, locale } = useLocale()

const calendarRef = ref<InstanceType<typeof FullCalendar> | null>(null)
const navAnimClass = ref<'tt-nav-left' | 'tt-nav-right' | 'tt-nav-fade' | ''>('')

function triggerNavAnimation(nextClass: 'tt-nav-left' | 'tt-nav-right' | 'tt-nav-fade') {
  navAnimClass.value = ''
  if (import.meta.client) {
    requestAnimationFrame(() => {
      navAnimClass.value = nextClass
    })
  }
}

const COLOR_CARD_STYLES: Record<TimetableColor, string> = {
  blue: 'border-l-[3px] border-l-blue-500 border-blue-500/30 bg-blue-500/12 text-blue-950 dark:bg-blue-500/18 dark:text-blue-100',
  emerald: 'border-l-[3px] border-l-emerald-500 border-emerald-500/30 bg-emerald-500/12 text-emerald-950 dark:bg-emerald-500/18 dark:text-emerald-100',
  amber: 'border-l-[3px] border-l-amber-500 border-amber-500/30 bg-amber-500/14 text-amber-950 dark:bg-amber-500/18 dark:text-amber-100',
  rose: 'border-l-[3px] border-l-rose-500 border-rose-500/30 bg-rose-500/12 text-rose-950 dark:bg-rose-500/18 dark:text-rose-100',
  violet: 'border-l-[3px] border-l-violet-500 border-violet-500/30 bg-violet-500/12 text-violet-950 dark:bg-violet-500/18 dark:text-violet-100',
  slate: 'border-l-[3px] border-l-slate-500 border-slate-500/30 bg-slate-500/12 text-slate-900 dark:bg-slate-500/20 dark:text-slate-100',
}

function toSnappedLocalTime(date: Date): string {
  const mins = snapMinutesTo15(date.getHours() * 60 + date.getMinutes())
  return minutesToTime(Math.max(6 * 60, Math.min(21 * 60 + 45, mins)))
}

function extractLocalTimes(start: Date, end: Date | null): { date: string, startTime: string, endTime: string } {
  const date = toLocalIsoDate(start)
  const startTime = toSnappedLocalTime(start)
  let endMins = end ? snapMinutesTo15(end.getHours() * 60 + end.getMinutes()) : timeToMinutes(startTime) + 60
  const startMins = timeToMinutes(startTime)
  if (end && toLocalIsoDate(end) !== date) {
    endMins = 22 * 60
  }
  if (endMins <= startMins) {
    endMins = Math.min(22 * 60, startMins + 30)
  }
  if (endMins <= startMins) {
    endMins = Math.min(22 * 60, startMins + 15)
  }
  return {
    date,
    startTime,
    endTime: minutesToTime(Math.min(22 * 60, endMins)),
  }
}

const fcEvents = computed<EventInput[]>(() =>
  props.occurrences.map(occ => ({
    id: occ.id,
    title: occ.title,
    start: `${occ.date}T${occ.startTime}:00`,
    end: `${occ.date}T${occ.endTime}:00`,
    editable: !props.readonly && !occ.locked,
    startEditable: !props.readonly && !occ.locked,
    durationEditable: !props.readonly && !occ.locked,
    classNames: ['fc-sroknh-event'],
    extendedProps: { occ },
  })),
)

function handleSelect(info: DateSelectArg) {
  if (props.readonly)
    return
  const date = toLocalIsoDate(info.start)
  const startMins = Math.max(6 * 60, Math.min(21 * 60 + 45, snapMinutesTo15(info.start.getHours() * 60 + info.start.getMinutes())))
  let endMins = snapMinutesTo15(info.end.getHours() * 60 + info.end.getMinutes())
  if (toLocalIsoDate(info.end) !== date) {
    endMins = 22 * 60
  }
  // Single-slot click (<= 30m) defaults to a clean 60-minute block
  if (endMins - startMins <= 30) {
    endMins = Math.min(22 * 60, startMins + 60)
  }
  calendarRef.value?.getApi().unselect()
  emit('slotSelect', {
    date,
    startTime: minutesToTime(startMins),
    endTime: minutesToTime(endMins),
  })
}

function handleEventClick(info: EventClickArg) {
  const occ = info.event.extendedProps?.occ as TimetableOccurrence | undefined
  if (occ) {
    emit('eventClick', occ)
  }
}

function handleEventDrop(info: EventDropArg) {
  const occ = info.event.extendedProps?.occ as TimetableOccurrence | undefined
  if (!occ || occ.locked || !info.event.start) {
    info.revert()
    return
  }
  const { date, startTime, endTime } = extractLocalTimes(info.event.start, info.event.end)
  emit('eventMove', {
    occurrence: occ,
    newDate: date,
    newStartTime: startTime,
    newEndTime: endTime,
    revert: info.revert,
  })
}

function handleEventResize(info: EventResizeDoneArg) {
  const occ = info.event.extendedProps?.occ as TimetableOccurrence | undefined
  if (!occ || occ.locked || !info.event.start) {
    info.revert()
    return
  }
  const { date, startTime, endTime } = extractLocalTimes(info.event.start, info.event.end)
  emit('eventResize', {
    occurrence: occ,
    newDate: date,
    newStartTime: startTime,
    newEndTime: endTime,
    revert: info.revert,
  })
}

const calendarOptions = computed<CalendarOptions>(() => ({
  plugins: [timeGridPlugin, interactionPlugin],
  initialView: props.view === 'day' ? 'timeGridDay' : 'timeGridWeek',
  initialDate: props.selectedDate,
  headerToolbar: false,
  firstDay: 1,
  locales: [kmLocale],
  locale: locale.value === 'km' ? 'km' : 'en',
  timeZone: 'local',
  allDaySlot: false,
  slotMinTime: '06:00:00',
  slotMaxTime: '22:00:00',
  scrollTime: '07:00:00',
  slotDuration: '00:30:00',
  snapDuration: '00:15:00',
  slotLabelInterval: '01:00:00',
  slotLabelFormat: {
    hour: 'numeric',
    minute: '2-digit',
    meridiem: 'short',
  },
  eventTimeFormat: {
    hour: 'numeric',
    minute: '2-digit',
    meridiem: 'short',
  },
  dayHeaderFormat: {
    weekday: 'short',
    day: 'numeric',
  },
  height: props.fillHeight ? '100%' : 'auto',
  expandRows: true,
  nowIndicator: true,
  eventOverlap: true,
  slotEventOverlap: false,
  selectable: !props.readonly,
  selectMirror: !props.readonly,
  editable: !props.readonly,
  eventLongPressDelay: 250,
  selectLongPressDelay: 250,
  longPressDelay: 250,
  events: fcEvents.value,
  select: handleSelect,
  eventClick: handleEventClick,
  eventDrop: handleEventDrop,
  eventResize: handleEventResize,
}))

watch(() => props.selectedDate, (nextDate, prevDate) => {
  const api = calendarRef.value?.getApi()
  if (api) {
    api.gotoDate(nextDate)
  }
  if (prevDate && nextDate !== prevDate) {
    triggerNavAnimation(nextDate > prevDate ? 'tt-nav-left' : 'tt-nav-right')
  }
})

watch(() => props.view, (nextView, prevView) => {
  const api = calendarRef.value?.getApi()
  if (!api)
    return
  const targetView = nextView === 'day' ? 'timeGridDay' : 'timeGridWeek'
  if (api.view.type !== targetView) {
    api.changeView(targetView, props.selectedDate)
  }
  if (prevView && nextView !== prevView) {
    triggerNavAnimation('tt-nav-fade')
  }
})

function eventOcc(arg: { event: { extendedProps: Record<string, any> } }): TimetableOccurrence | null {
  return (arg.event.extendedProps?.occ as TimetableOccurrence | undefined) ?? null
}

function durationMinutes(occ: TimetableOccurrence): number {
  return Math.max(15, timeToMinutes(occ.endTime) - timeToMinutes(occ.startTime))
}

function headerWeekdayLabel(arg: DayHeaderContentArg): string {
  const loc = locale.value === 'km' ? 'km-KH' : 'en-US'
  return arg.date.toLocaleDateString(loc, { weekday: 'short' })
}

function headerDayNumber(arg: DayHeaderContentArg): number {
  return arg.date.getDate()
}
</script>

<template>
  <div class="timetable-shell flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
    <ClientOnly>
      <div class="flex-1 min-h-0 w-full overflow-x-auto">
        <div
          class="motion-reveal-fade h-full"
          :class="[
            view === 'week' ? 'max-sm:min-w-[640px] sm:min-w-0 w-full' : 'w-full',
            navAnimClass,
          ]"
          @animationend="navAnimClass = ''"
        >
          <FullCalendar ref="calendarRef" :options="calendarOptions">
            <template #dayHeaderContent="arg">
              <div class="flex flex-col items-center justify-center gap-0.5 py-0.5">
                <span
                  class="text-[10px] font-semibold tracking-wider uppercase"
                  :class="arg.isToday ? 'text-primary' : 'text-muted-foreground'"
                >
                  {{ headerWeekdayLabel(arg) }}
                </span>
                <span
                  class="motion-pill inline-flex size-7 items-center justify-center rounded-full text-xs font-semibold tabular-nums"
                  :class="arg.isToday
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-foreground hover:bg-muted'"
                >
                  {{ headerDayNumber(arg) }}
                </span>
              </div>
            </template>

            <template #eventContent="arg">
              <div
                v-if="eventOcc(arg)"
                class="pressable flex h-full w-full flex-col justify-between gap-0.5 overflow-hidden rounded-lg border px-2 py-1 text-[11px] leading-snug transition-[transform,box-shadow] duration-150 hover:shadow-sm"
                :class="[
                  eventOcc(arg)!.cancelled
                    ? 'border-dashed border-muted-foreground/45 bg-muted/65 text-muted-foreground opacity-75'
                    : COLOR_CARD_STYLES[eventOcc(arg)!.color],
                  eventOcc(arg)!.hasConflict ? 'ring-1 ring-amber-500/70' : '',
                  eventOcc(arg)!.locked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing',
                ]"
              >
                <div class="flex items-start justify-between gap-1 min-w-0">
                  <span
                    class="font-semibold line-clamp-1 break-words"
                    :class="eventOcc(arg)!.cancelled ? 'line-through' : ''"
                  >
                    {{ eventOcc(arg)!.title }}
                  </span>
                  <div class="flex shrink-0 items-center gap-0.5 pt-0.5">
                    <Icon
                      v-if="eventOcc(arg)!.hasConflict"
                      name="i-lucide-alert-triangle"
                      class="size-3 text-amber-600 dark:text-amber-400"
                      :title="t('timetable.conflictHint')"
                    />
                    <Icon
                      v-if="eventOcc(arg)!.kind === 'announcement'"
                      name="i-lucide-megaphone"
                      class="size-3 opacity-80"
                    />
                    <Icon
                      v-else-if="eventOcc(arg)!.kind === 'makeup'"
                      name="i-lucide-calendar-check"
                      class="size-3 opacity-80"
                    />
                    <Icon
                      v-else-if="eventOcc(arg)!.cancelled"
                      name="i-lucide-calendar-x"
                      class="size-3 text-destructive"
                    />
                    <Icon
                      v-else-if="eventOcc(arg)!.locked"
                      name="i-lucide-lock"
                      class="size-3 opacity-70"
                    />
                    <Icon
                      v-else-if="eventOcc(arg)!.isRecurring"
                      name="i-lucide-repeat"
                      class="size-3 opacity-70"
                    />
                  </div>
                </div>

                <div
                  v-if="durationMinutes(eventOcc(arg)!) >= 40"
                  class="flex flex-wrap items-center gap-1 text-[10px] leading-tight opacity-85"
                >
                  <span class="truncate tabular-nums">
                    {{ formatClockTime(eventOcc(arg)!.startTime) }} – {{ formatClockTime(eventOcc(arg)!.endTime) }}
                  </span>
                </div>

                <div
                  v-if="durationMinutes(eventOcc(arg)!) >= 45 && (eventOcc(arg)!.cancelled || eventOcc(arg)!.kind === 'makeup' || eventOcc(arg)!.kind === 'announcement' || eventOcc(arg)!.grade || (showUnpaidBadges && (eventOcc(arg)!.unpaidCount ?? 0) > 0) || eventOcc(arg)!.hasConflict)"
                  class="flex flex-wrap items-center gap-1 pt-0.5 overflow-hidden"
                >
                  <span
                    v-if="eventOcc(arg)!.cancelled"
                    class="inline-flex items-center rounded bg-destructive/15 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-destructive"
                  >
                    {{ t('timetable.cancelledTag') }}
                  </span>
                  <span
                    v-else-if="eventOcc(arg)!.kind === 'makeup'"
                    class="inline-flex items-center rounded bg-primary/15 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-primary"
                  >
                    {{ t('timetable.makeupTag') }}
                  </span>
                  <span
                    v-else-if="eventOcc(arg)!.kind === 'announcement'"
                    class="inline-flex max-w-full truncate rounded bg-background/75 px-1 py-0.5 text-[9.5px] font-medium leading-none text-foreground"
                  >
                    {{ eventOcc(arg)!.audienceLabel || t('timetable.allStudentsTag') }}
                  </span>
                  <span
                    v-if="!eventOcc(arg)!.cancelled && eventOcc(arg)!.grade && eventOcc(arg)!.kind !== 'announcement'"
                    class="inline-flex max-w-full truncate rounded bg-background/70 px-1 py-0.5 text-[9.5px] font-medium leading-none text-foreground"
                  >
                    {{ eventOcc(arg)!.grade }}
                  </span>
                  <span
                    v-if="!eventOcc(arg)!.cancelled && showUnpaidBadges && (eventOcc(arg)!.unpaidCount ?? 0) > 0"
                    class="inline-flex items-center rounded bg-destructive/15 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-destructive"
                  >
                    {{ t('timetable.unpaidBadge', { count: eventOcc(arg)!.unpaidCount! }) }}
                  </span>
                  <span
                    v-if="eventOcc(arg)!.hasConflict"
                    class="inline-flex items-center rounded bg-amber-500/20 px-1 py-0.5 text-[9.5px] font-semibold leading-none text-amber-800 dark:text-amber-300"
                  >
                    {{ t('timetable.conflictBadge') }}
                  </span>
                </div>
              </div>
            </template>
          </FullCalendar>
        </div>
      </div>

      <template #fallback>
        <div class="flex h-full min-h-[420px] flex-col gap-3 p-4">
          <div class="grid grid-cols-7 gap-2">
            <Skeleton v-for="i in 7" :key="i" class="h-10 w-full rounded-md" />
          </div>
          <div class="flex-1 space-y-2 overflow-hidden">
            <Skeleton v-for="r in 8" :key="r" class="h-12 w-full rounded-md" />
          </div>
        </div>
      </template>
    </ClientOnly>
  </div>
</template>

<style>
.timetable-shell .fc {
  --fc-border-color: color-mix(in oklab, var(--border) 75%, transparent);
  --fc-page-bg-color: var(--card);
  --fc-neutral-bg-color: var(--muted);
  --fc-today-bg-color: color-mix(in oklab, var(--primary) 5%, transparent);
  --fc-now-indicator-color: var(--destructive);
  --fc-event-bg-color: transparent;
  --fc-event-border-color: transparent;
  --fc-event-text-color: var(--foreground);
  --fc-highlight-color: color-mix(in oklab, var(--primary) 14%, transparent);
  font-family: var(--font-sans);
  height: 100%;
}

.timetable-shell .fc .fc-scrollgrid {
  border: none;
}

.timetable-shell .fc .fc-col-header-cell {
  padding: 0.35rem 0.25rem;
  background-color: color-mix(in oklab, var(--muted) 35%, var(--card));
}

.timetable-shell .fc .fc-col-header-cell-cushion {
  text-decoration: none;
  display: block;
  width: 100%;
}

.timetable-shell .fc .fc-timegrid-axis {
  width: 64px;
}

.timetable-shell .fc .fc-timegrid-slot {
  height: 1.75rem;
}

.timetable-shell .fc .fc-timegrid-slot-minor {
  border-top-style: solid;
  border-top-color: color-mix(in oklab, var(--border) 32%, transparent);
}

.timetable-shell .fc .fc-timegrid-slot-label-cushion {
  font-size: 0.6875rem;
  color: var(--muted-foreground);
  font-variant-numeric: tabular-nums;
  padding-right: 0.5rem;
}

.timetable-shell .fc .fc-timegrid-event {
  background: transparent;
  border: none;
  box-shadow: none;
  margin: 1px 2px;
}

.timetable-shell .fc .fc-timegrid-event .fc-event-main {
  padding: 0;
  overflow: hidden;
}

.timetable-shell .fc .fc-timegrid-now-indicator-line {
  border-top-width: 2px;
  border-color: var(--destructive);
}

.timetable-shell .fc .fc-timegrid-now-indicator-arrow {
  border-color: var(--destructive);
  border-top-color: transparent;
  border-bottom-color: transparent;
}

@keyframes tt-nav-left {
  from {
    opacity: 0.55;
    transform: translate3d(14px, 0, 0);
  }

  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

@keyframes tt-nav-right {
  from {
    opacity: 0.55;
    transform: translate3d(-14px, 0, 0);
  }

  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

@keyframes tt-nav-fade {
  from {
    opacity: 0.55;
    transform: translate3d(0, 6px, 0);
  }

  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.tt-nav-left {
  animation: tt-nav-left 220ms var(--ease-smooth) both;
}

.tt-nav-right {
  animation: tt-nav-right 220ms var(--ease-smooth) both;
}

.tt-nav-fade {
  animation: tt-nav-fade 220ms var(--ease-smooth) both;
}

@media (prefers-reduced-motion: reduce) {
  .tt-nav-left,
  .tt-nav-right,
  .tt-nav-fade {
    animation: none !important;
  }
}
</style>
