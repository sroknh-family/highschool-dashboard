<script setup lang="ts">
import type { AnnouncementDTO, ClassDTO, ClassSessionOverrideDTO, TimetableOccurrence } from '#shared/types/domain'
import type { TimetableViewMode } from '~/composables/useTimetable'
import { formatClassDisplayName } from '#shared/constants/content'
import { formatClockTime } from '#shared/utils/classSchedule'
import {
  addDaysToIsoDate,
  expandAnnouncementOccurrencesForDates,
  expandClassOccurrencesForDates,
  getMondayOfWeek,
  getWeekDates,
  markOverlappingOccurrences,
  parseLocalIsoDate,
} from '#shared/utils/timetable'
import { cambodiaClock } from '~/utils/studentSchedule'

const props = withDefaults(defineProps<{
  classes: ClassDTO[]
  announcements?: AnnouncementDTO[]
  overrides?: ClassSessionOverrideDTO[]
  loading?: boolean
}>(), {
  announcements: () => [],
  overrides: () => [],
  loading: false,
})

const emit = defineEmits<{
  openMaterials: [classId: string]
}>()

const { t, locale } = useLocale()
const route = useRoute()
const router = useRouter()

const todayIso = cambodiaClock(new Date()).date
const selectedDate = ref<string>(
  typeof route.query.date === 'string' && parseLocalIsoDate(route.query.date)
    ? route.query.date
    : todayIso,
)
const calendarView = ref<TimetableViewMode>(
  route.query.view === 'day' || route.query.view === 'week'
    ? route.query.view
    : 'week',
)
const hasExplicitView = ref(route.query.view === 'day' || route.query.view === 'week')
const selectedOccurrence = ref<TimetableOccurrence | null>(null)
const showExportDialog = ref(false)

onMounted(() => {
  if (!hasExplicitView.value && window.innerWidth < 768) {
    calendarView.value = 'day'
  }
})

watch([selectedDate, calendarView], ([dateVal, viewVal]) => {
  if (!import.meta.client || route.query.tab !== 'schedule')
    return
  const nextQuery: Record<string, string> = {}
  for (const [k, v] of Object.entries(route.query)) {
    if (typeof v === 'string' && k !== 'date' && k !== 'view')
      nextQuery[k] = v
  }
  nextQuery.date = dateVal
  nextQuery.view = viewVal
  if (route.query.date !== nextQuery.date || route.query.view !== nextQuery.view) {
    void router.replace({ query: nextQuery })
  }
})

const weekStartIso = computed(() => getMondayOfWeek(selectedDate.value))
const visibleDates = computed<string[]>(() =>
  calendarView.value === 'week'
    ? getWeekDates(weekStartIso.value)
    : [selectedDate.value],
)

const expanded = computed(() =>
  expandClassOccurrencesForDates(props.classes, visibleDates.value, undefined, props.overrides),
)

const announcementOccurrences = computed(() =>
  expandAnnouncementOccurrencesForDates(props.announcements, visibleDates.value, {
    includeDrafts: false,
  }),
)

const occurrences = computed<TimetableOccurrence[]>(() =>
  markOverlappingOccurrences([...expanded.value.occurrences, ...announcementOccurrences.value]),
)

const activeEnrolledClasses = computed(() => props.classes.filter(c => c.active))
const hasScheduledAnnouncements = computed(() =>
  props.announcements.some(a => Boolean(a.published && a.event_date && a.start_time && a.end_time)),
)
const hasAnythingToShow = computed(() => activeEnrolledClasses.value.length > 0 || hasScheduledAnnouncements.value)

const weekChanges = computed(() => {
  const weekSet = new Set(getWeekDates(weekStartIso.value))
  const activeClassMap = new Map(activeEnrolledClasses.value.map(cls => [cls.id, cls]))
  return props.overrides
    .filter(ov => activeClassMap.has(ov.class_id) && (weekSet.has(ov.original_date) || (ov.makeup_date ? weekSet.has(ov.makeup_date) : false)))
    .map((ov) => {
      const cls = activeClassMap.get(ov.class_id) ?? ov.classInfo
      const label = cls ? formatClassDisplayName(cls) : 'Class'
      const statusText = ov.status === 'rescheduled' && ov.makeup_date && ov.makeup_start_time && ov.makeup_end_time
        ? t('timetable.movedTo', {
            date: ov.makeup_date,
            time: `${formatClockTime(ov.makeup_start_time)} – ${formatClockTime(ov.makeup_end_time)}`,
          })
        : t('timetable.cancelledTag')
      return {
        id: ov.id,
        label,
        originalDate: ov.original_date,
        status: ov.status,
        statusText,
        reason: ov.reason,
      }
    })
})

const dateRangeLabel = computed(() => {
  const loc = locale.value === 'km' ? 'km-KH' : 'en-US'
  if (calendarView.value === 'day') {
    const dt = parseLocalIsoDate(selectedDate.value) ?? new Date()
    return dt.toLocaleDateString(loc, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  }
  const startDt = parseLocalIsoDate(weekStartIso.value) ?? new Date()
  const endDt = parseLocalIsoDate(addDaysToIsoDate(weekStartIso.value, 6)) ?? new Date()
  const startStr = startDt.toLocaleDateString(loc, { month: 'short', day: 'numeric' })
  const endStr = endDt.toLocaleDateString(loc, { month: 'short', day: 'numeric', year: 'numeric' })
  return `${startStr} – ${endStr}`
})

function goPrev() {
  selectedDate.value = addDaysToIsoDate(selectedDate.value, calendarView.value === 'week' ? -7 : -1)
}

function goNext() {
  selectedDate.value = addDaysToIsoDate(selectedDate.value, calendarView.value === 'week' ? 7 : 1)
}

function goToday() {
  selectedDate.value = toLocalIsoDate(new Date())
}

function setView(mode: TimetableViewMode) {
  hasExplicitView.value = true
  calendarView.value = mode
}

function handleViewMaterials(classId: string) {
  selectedOccurrence.value = null
  emit('openMaterials', classId)
}
</script>

<template>
  <div class="space-y-3">
    <Transition name="fade-swap" mode="out-in">
      <MotionCardSkeleton v-if="loading && classes.length === 0" key="loading" :count="2" />

      <MotionEmptyState
        v-else-if="!hasAnythingToShow"
        key="empty"
        illustration="empty-docs"
        :title="t('timetable.studentEmptyTitle')"
        :description="t('timetable.studentEmptyDesc')"
      />

      <div v-else key="content" class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 shadow-xs">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-sm font-semibold tracking-tight sm:text-base">
              {{ t('timetable.studentScheduleTitle') }}
            </h2>
            <div class="flex items-center gap-1">
              <Button variant="outline" size="sm" class="pressable h-8 w-8 p-0" @click="goPrev">
                <Icon name="i-lucide-chevron-left" class="size-4" />
                <span class="sr-only">{{ t('timetable.prev') }}</span>
              </Button>
              <Button variant="outline" size="sm" class="motion-pill pressable h-8 px-2.5 text-xs" @click="goToday">
                {{ t('timetable.today') }}
              </Button>
              <Button variant="outline" size="sm" class="pressable h-8 w-8 p-0" @click="goNext">
                <Icon name="i-lucide-chevron-right" class="size-4" />
                <span class="sr-only">{{ t('timetable.next') }}</span>
              </Button>
            </div>
            <Transition name="fade-swap" mode="out-in">
              <span :key="dateRangeLabel" class="text-xs font-semibold text-foreground sm:text-sm">
                {{ dateRangeLabel }}
              </span>
            </Transition>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="inline-flex rounded-lg bg-muted p-0.5">
              <button
                type="button"
                class="motion-pill pressable rounded-md px-2.5 py-1 text-xs font-medium"
                :class="calendarView === 'week' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
                @click="setView('week')"
              >
                {{ t('timetable.weekView') }}
              </button>
              <button
                type="button"
                class="motion-pill pressable rounded-md px-2.5 py-1 text-xs font-medium"
                :class="calendarView === 'day' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
                @click="setView('day')"
              >
                {{ t('timetable.dayView') }}
              </button>
            </div>

            <Button variant="outline" size="sm" class="pressable h-8 px-2.5 text-xs" @click="showExportDialog = true">
              <Icon name="i-lucide-calendar-arrow-down" class="mr-1.5 size-3.5" />
              {{ t('timetable.exportCalendar') }}
            </Button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3 px-1 text-xs text-muted-foreground">
          <span class="inline-flex items-center gap-1.5">
            <span class="size-2 rounded-full bg-blue-500" />
            {{ t('timetable.legendClasses') }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="size-2 rounded-full bg-emerald-500" />
            {{ t('timetable.legendMakeup') }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="size-2 rounded-full bg-amber-500" />
            {{ t('timetable.legendNotices') }}
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="size-2 rounded-full bg-rose-500" />
            {{ t('timetable.legendCancelled') }}
          </span>
        </div>

        <Transition name="fade-swap" mode="out-in">
          <div
            v-if="weekChanges.length > 0"
            key="changes"
            class="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-xs space-y-1.5"
          >
            <div class="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
              <Icon name="i-lucide-calendar-clock" class="size-3.5 shrink-0" />
              <span>{{ t('timetable.weekUpdatesTitle') }}</span>
            </div>
            <TransitionGroup name="list" tag="div" class="relative flex flex-wrap gap-2">
              <div
                v-for="chg in weekChanges"
                :key="chg.id"
                class="motion-pill inline-flex flex-wrap items-center gap-1.5 rounded-md border bg-background/80 px-2.5 py-1"
              >
                <span class="font-medium text-foreground">{{ chg.label }}</span>
                <span class="text-muted-foreground">({{ chg.originalDate }})</span>
                <span :class="chg.status === 'rescheduled' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'">
                  · {{ chg.statusText }}
                </span>
                <span v-if="chg.reason" class="text-muted-foreground">— {{ chg.reason }}</span>
              </div>
            </TransitionGroup>
          </div>
        </Transition>

        <div class="h-[calc(100dvh-18rem)] min-h-[460px] max-h-[760px]">
          <TimetableCalendar
            :occurrences="occurrences"
            :selected-date="selectedDate"
            :view="calendarView"
            :readonly="true"
            :show-unpaid-badges="false"
            @event-click="occ => { selectedOccurrence = occ }"
          />
        </div>
      </div>
    </Transition>

    <TimetablePopover
      :occurrence="selectedOccurrence"
      :readonly="true"
      @close="selectedOccurrence = null"
      @view-materials="handleViewMaterials"
    />

    <TimetableCalendarExportDialog
      v-model:open="showExportDialog"
      :classes="classes"
      :overrides="overrides"
      :announcements="announcements"
      :is-admin="false"
      :reference-date="selectedDate"
    />
  </div>
</template>
