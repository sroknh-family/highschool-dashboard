<script setup lang="ts">
import type { ClassDTO, TimetableOccurrence } from '#shared/types/domain'
import type { TimetableViewMode } from '~/composables/useTimetable'
import {
  addDaysToIsoDate,
  expandClassOccurrencesForDates,
  getMondayOfWeek,
  getWeekDates,
  markOverlappingOccurrences,
  parseLocalIsoDate,
  toLocalIsoDate,
} from '#shared/utils/timetable'

const props = withDefaults(defineProps<{
  classes: ClassDTO[]
  loading?: boolean
}>(), {
  loading: false,
})

const emit = defineEmits<{
  openMaterials: [classId: string]
}>()

const { t, locale } = useLocale()
const route = useRoute()
const router = useRouter()

const todayIso = toLocalIsoDate(new Date())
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
  expandClassOccurrencesForDates(props.classes, visibleDates.value),
)

const occurrences = computed<TimetableOccurrence[]>(() =>
  markOverlappingOccurrences(expanded.value.occurrences),
)

const activeEnrolledClasses = computed(() => props.classes.filter(c => c.active))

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
    <MotionCardSkeleton v-if="loading && classes.length === 0" :count="2" />

    <MotionEmptyState
      v-else-if="activeEnrolledClasses.length === 0"
      illustration="empty-docs"
      :title="t('timetable.studentEmptyTitle')"
      :description="t('timetable.studentEmptyDesc')"
    />

    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 shadow-xs">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-sm font-semibold tracking-tight sm:text-base">
            {{ t('timetable.studentScheduleTitle') }}
          </h2>
          <div class="flex items-center gap-1">
            <Button variant="outline" size="sm" class="h-8 w-8 p-0" @click="goPrev">
              <Icon name="i-lucide-chevron-left" class="size-4" />
              <span class="sr-only">{{ t('timetable.prev') }}</span>
            </Button>
            <Button variant="outline" size="sm" class="h-8 px-2.5 text-xs" @click="goToday">
              {{ t('timetable.today') }}
            </Button>
            <Button variant="outline" size="sm" class="h-8 w-8 p-0" @click="goNext">
              <Icon name="i-lucide-chevron-right" class="size-4" />
              <span class="sr-only">{{ t('timetable.next') }}</span>
            </Button>
          </div>
          <span class="text-xs font-semibold text-foreground sm:text-sm">
            {{ dateRangeLabel }}
          </span>
        </div>

        <div class="inline-flex rounded-lg bg-muted p-0.5">
          <button
            type="button"
            class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
            :class="calendarView === 'week' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
            @click="setView('week')"
          >
            {{ t('timetable.weekView') }}
          </button>
          <button
            type="button"
            class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
            :class="calendarView === 'day' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
            @click="setView('day')"
          >
            {{ t('timetable.dayView') }}
          </button>
        </div>
      </div>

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
    </template>

    <TimetablePopover
      :occurrence="selectedOccurrence"
      :readonly="true"
      @close="selectedOccurrence = null"
      @view-materials="handleViewMaterials"
    />
  </div>
</template>
