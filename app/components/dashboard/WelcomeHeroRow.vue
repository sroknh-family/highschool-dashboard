<script setup lang="ts">
import type {
  AdminSummaryDTO,
  AnnouncementDTO,
  ClassDTO,
  ClassOverridesResponseDTO,
  ClassPerformanceDTO,
  ScheduleSlotDTO,
  TimetableListResponseDTO,
} from '#shared/types/domain'
import { WEEKDAYS_SHORT } from '#shared/constants/content'
import { CLASS_DAY_TO_JS_DOW, formatClockTime, tryParseClassSchedule } from '#shared/utils/classSchedule'
import {
  expandAnnouncementOccurrencesForDates,
  expandClassOccurrencesForDates,
  expandCustomOccurrencesForDates,
} from '#shared/utils/timetable'
import { cambodiaClock, offsetSchoolDate, schoolWeekday } from '~/utils/studentSchedule'

const props = withDefaults(defineProps<{
  slots?: ScheduleSlotDTO[]
  classes?: ClassPerformanceDTO[]
  summary?: AdminSummaryDTO | null
}>(), {
  slots: () => [],
  classes: () => [],
  summary: null,
})

const { user } = useAuth()
const { settings } = useSchoolSettings()
const { t, locale } = useLocale()
const { formatMoney, formatTime } = useFormatters()

// Reuse timetable cache keys so calendar hover previews match /admin/timetable & warm its cache
const { data: timetableRes, refresh: refreshTimetable } = useInstantFetch<TimetableListResponseDTO>('/api/timetable', {
  key: 'admin-timetable',
})
const { data: overridesRes, refresh: refreshOverrides } = useInstantFetch<ClassOverridesResponseDTO>('/api/timetable/overrides', {
  key: 'admin-timetable-overrides',
})
const { data: announcementsRes, refresh: refreshAnnouncements } = useInstantFetch<AnnouncementDTO[]>('/api/announcements', {
  key: 'admin-announcements',
})
const { data: classesRes, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
  key: 'admin-classes',
})

useLiveTopics(['timetable'], () => {
  void refreshTimetable()
})

useLiveTopics(['classes', 'announcements'], () => {
  void refreshClasses()
  void refreshOverrides()
  void refreshAnnouncements()
})

const nowMs = useState('admin-hero-clock', () => Date.now())
useIntervalFn(() => {
  nowMs.value = Date.now()
}, 60_000)

const schoolNow = computed(() => cambodiaClock(new Date(nowMs.value)))
const todayIso = computed(() => schoolNow.value.date)
const todayDow = computed(() => schoolWeekday(todayIso.value))

const teacherName = computed(() =>
  settings.value.teacher_name?.trim() || user.value?.name?.trim() || 'Teacher',
)
const schoolName = computed(() =>
  settings.value.school_name?.trim() || 'Class Manager',
)

const greetingEyebrow = computed(() => {
  const hour = Number(schoolNow.value.time.slice(0, 2))
  const isKm = locale.value === 'km'
  if (hour < 12)
    return isKm ? 'អរុណសួស្តី' : 'GOOD MORNING'
  if (hour < 17)
    return isKm ? 'ទិវាសួស្តី' : 'GOOD AFTERNOON'
  return isKm ? 'សាយ័ណ្ហសួស្តី' : 'GOOD EVENING'
})

const TEACHING_QUOTES = [
  {
    en: 'Great teaching builds lasting confidence.',
    km: 'ការបង្រៀនល្អបង្កើតទំនុកចិត្តយូរអង្វែង។',
  },
  {
    en: 'Steady daily steps create bright futures.',
    km: 'ជំហានតូចៗរាល់ថ្ងៃបង្កើតអនាគតភ្លឺស្វាង។',
  },
  {
    en: 'Every clear lesson sparks lasting growth.',
    km: 'មេរៀនច្បាស់លាស់នីមួយៗបណ្តុះការរីកចម្រើន។',
  },
  {
    en: 'Patience in class shapes tomorrow’s leaders.',
    km: 'ភាពអត់ធ្មត់ក្នុងថ្នាក់បង្កើតអ្នកដឹកនាំថ្ងៃស្អែក។',
  },
  {
    en: 'Curiosity thrives where students feel seen.',
    km: 'ការចង់ដឹងរីកចម្រើនពេលសិស្សទទួលការលើកទឹកចិត្ត។',
  },
] as const

const todayClassesCount = computed(() => {
  const slotCount = props.slots.filter(slot => slot.weekday === todayDow.value).length
  if (slotCount > 0)
    return slotCount

  let count = 0
  for (const cls of props.classes) {
    const parsed = tryParseClassSchedule(cls.scheduleTime)
    if (!parsed)
      continue
    if (parsed.days.some(day => CLASS_DAY_TO_JS_DOW[day] === todayDow.value))
      count++
  }
  return count
})

const heroSlides = computed(() => {
  const isKm = locale.value === 'km'
  const dayNum = Number(todayIso.value.slice(8, 10)) || 1
  const quoteFor = (offset: number) => {
    const entry = TEACHING_QUOTES[(dayNum - 1 + offset) % TEACHING_QUOTES.length]!
    return isKm ? entry.km : entry.en
  }

  const activeStudents = props.summary?.totalActiveStudents ?? 0
  const pendingApprovals = props.summary?.pendingApprovals ?? 0
  const collectionRate = props.summary?.collectionRate ?? 0
  const currentMonth = props.summary?.currentMonth || todayIso.value.slice(0, 7)
  const alertCount = props.summary?.alertCount ?? 0
  const remainingAmount = props.summary?.monthlyTotalRemaining ?? 0

  return [
    {
      key: 'greeting',
      eyebrow: greetingEyebrow.value,
      headline: isKm
        ? `សូមស្វាគមន៍, ${teacherName.value}`
        : `Welcome back, ${teacherName.value}`,
      subtitle: isKm
        ? `ត្រៀមខ្លួនសម្រាប់ថ្ងៃបង្រៀនដ៏ល្អនៅ ${schoolName.value}។`
        : `Ready for a great day at ${schoolName.value}.`,
      quote: quoteFor(0),
    },
    {
      key: 'classroom',
      eyebrow: isKm ? 'កាលវិភាគថ្ងៃនេះ' : 'TODAY’S SCHEDULE',
      headline: isKm
        ? `${todayClassesCount.value} ថ្នាក់ · សិស្ស ${activeStudents} នាក់`
        : `${todayClassesCount.value} class${todayClassesCount.value === 1 ? '' : 'es'} · ${activeStudents} student${activeStudents === 1 ? '' : 's'}`,
      subtitle: pendingApprovals > 0
        ? (isKm
            ? `មានសំណើ ${pendingApprovals} កំពុងរង់ចាំពិនិត្យ។`
            : `${pendingApprovals} approval${pendingApprovals === 1 ? '' : 's'} waiting for review.`)
        : (isKm
            ? 'សំណើសិស្សទាំងអស់ត្រូវបានពិនិត្យរួចរាល់។'
            : 'All student approvals are up to date.'),
      quote: quoteFor(1),
    },
    {
      key: 'tuition',
      eyebrow: isKm ? `ថ្លៃសិក្សា · ${currentMonth}` : `TUITION · ${currentMonth}`,
      headline: isKm
        ? `ប្រមូលបាន ${collectionRate}% ខែនេះ`
        : `${collectionRate}% collected this month`,
      subtitle: alertCount > 0
        ? (isKm
            ? `សិស្ស ${alertCount} នាក់ · នៅសល់ ${formatMoney(remainingAmount, 'USD')}។`
            : `${alertCount} student${alertCount === 1 ? '' : 's'} · ${formatMoney(remainingAmount, 'USD')} remaining.`)
        : (isKm
            ? 'វិក្កយបត្រថ្លៃសិក្សាទាំងអស់បានបង់រួចរាល់។'
            : 'Every tuition invoice is settled.'),
      quote: quoteFor(2),
    },
  ]
})

const activeSlideIdx = ref(0)
const isHovered = ref(false)
const prefersReducedMotion = ref(false)
const heroSectionRef = ref<HTMLElement | null>(null)
const parallaxX = ref(0)
const parallaxY = ref(0)

onMounted(() => {
  prefersReducedMotion.value = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
})

function handleHeroMouseMove(e: MouseEvent) {
  if (prefersReducedMotion.value || !heroSectionRef.value)
    return
  const rect = heroSectionRef.value.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0)
    return
  const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2
  const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2
  parallaxX.value = Math.max(-10, Math.min(10, nx * 10))
  parallaxY.value = Math.max(-7, Math.min(7, ny * 7))
}

function handleHeroMouseLeave() {
  isHovered.value = false
  parallaxX.value = 0
  parallaxY.value = 0
}

const activeSlide = computed(() => heroSlides.value[activeSlideIdx.value % heroSlides.value.length] ?? heroSlides.value[0]!)

useIntervalFn(() => {
  if (isHovered.value || prefersReducedMotion.value)
    return
  if (typeof document !== 'undefined' && document.hidden)
    return
  activeSlideIdx.value = (activeSlideIdx.value + 1) % heroSlides.value.length
}, 6_500)

const anchorDate = ref<string>(todayIso.value)
const calendarDirection = ref<1 | -1>(1)
const isOffsetFromToday = computed(() => anchorDate.value !== todayIso.value)

const monthYearLabel = computed(() => {
  return new Intl.DateTimeFormat(locale.value === 'km' ? 'km-KH' : 'en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${anchorDate.value}T00:00:00Z`))
})

interface CalendarDayPreviewItem {
  id: string
  title: string
  time: string
  sortKey: string
  kind: 'class' | 'custom' | 'announcement' | 'makeup' | 'slot'
  cancelled?: boolean
}

const visibleCalendarDates = computed(() => {
  const anchorDow = schoolWeekday(anchorDate.value)
  const currentWeekStart = offsetSchoolDate(anchorDate.value, -anchorDow)
  const gridStart = offsetSchoolDate(currentWeekStart, -7)
  return Array.from({ length: 21 }, (_, idx) => offsetSchoolDate(gridStart, idx))
})

const dayPreviewMap = computed(() => {
  const dates = visibleCalendarDates.value
  const map = new Map<string, CalendarDayPreviewItem[]>()
  for (const iso of dates) {
    map.set(iso, [])
  }

  const fullClasses = classesRes.value ?? []
  const overrides = overridesRes.value?.items ?? []
  const customEvents = timetableRes.value?.items ?? []
  const announcements = announcementsRes.value ?? []

  if (fullClasses.length > 0 || customEvents.length > 0 || announcements.length > 0) {
    const { occurrences: classOccs } = expandClassOccurrencesForDates(fullClasses, dates, new Map(), overrides)
    const customOccs = expandCustomOccurrencesForDates(customEvents, dates)
    const annOccs = expandAnnouncementOccurrencesForDates(announcements, dates, { includeDrafts: false })

    for (const occ of [...classOccs, ...customOccs, ...annOccs]) {
      const list = map.get(occ.date)
      if (!list)
        continue
      list.push({
        id: occ.id,
        title: occ.title,
        time: formatClockTime(occ.startTime),
        sortKey: occ.startTime,
        kind: occ.kind,
        cancelled: occ.cancelled,
      })
    }
  }
  else {
    // Immediate fallback from summary props before timetable caches resolve
    for (const iso of dates) {
      const dow = schoolWeekday(iso)
      const list = map.get(iso)!
      for (const cls of props.classes) {
        const parsed = tryParseClassSchedule(cls.scheduleTime)
        if (!parsed)
          continue
        if (parsed.days.some(day => CLASS_DAY_TO_JS_DOW[day] === dow)) {
          list.push({
            id: `cls-${cls.classId}-${iso}`,
            title: [cls.subject, cls.grade].filter(Boolean).join(' · ') || cls.className,
            time: formatClockTime(parsed.startTime),
            sortKey: parsed.startTime,
            kind: 'class',
          })
        }
      }
    }
  }

  // Fallback weekly teaching slots for dates without expanded items
  for (const iso of dates) {
    const list = map.get(iso)!
    if (list.length === 0) {
      const dow = schoolWeekday(iso)
      for (const slot of props.slots) {
        if (slot.weekday !== dow)
          continue
        list.push({
          id: `slot-${slot.id}-${iso}`,
          title: slot.room ? `${locale.value === 'km' ? 'ម៉ោងបង្រៀន' : 'Teaching'} · ${slot.room}` : (locale.value === 'km' ? 'ម៉ោងបង្រៀន' : 'Teaching slot'),
          time: formatClockTime(formatTime(slot.start_time)),
          sortKey: formatTime(slot.start_time),
          kind: 'slot',
        })
      }
    }
    list.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
  }

  return map
})

const calendarDays = computed(() => {
  const anchorMonth = anchorDate.value.slice(0, 7)
  const loc = locale.value === 'km' ? 'km-KH' : 'en-US'
  const headerFmt = new Intl.DateTimeFormat(loc, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

  return visibleCalendarDates.value.map((iso) => {
    const items = dayPreviewMap.value.get(iso) ?? []
    const activeItems = items.filter(i => !i.cancelled)
    return {
      iso,
      dayLabel: iso.slice(8, 10),
      fullDateLabel: headerFmt.format(new Date(`${iso}T00:00:00Z`)),
      isToday: iso === todayIso.value,
      inMonth: iso.slice(0, 7) === anchorMonth,
      items,
      hasClasses: activeItems.length > 0,
    }
  })
})

function previewDotClass(item: CalendarDayPreviewItem): string {
  if (item.cancelled)
    return 'bg-muted-foreground/40'
  if (item.kind === 'makeup')
    return 'bg-emerald-500'
  if (item.kind === 'announcement')
    return 'bg-amber-500'
  if (item.kind === 'custom')
    return 'bg-sky-500'
  return 'bg-primary'
}

function shiftCalendar(days: number) {
  calendarDirection.value = days >= 0 ? 1 : -1
  anchorDate.value = offsetSchoolDate(anchorDate.value, days)
}

function resetCalendarToToday() {
  calendarDirection.value = anchorDate.value > todayIso.value ? -1 : 1
  anchorDate.value = todayIso.value
}
</script>

<template>
  <div class="grid gap-4 lg:grid-cols-12">
    <!-- Left: Greeting Hero Banner with kinetic art Lottie & fixed-shape dynamic text -->
    <section
      ref="heroSectionRef"
      class="motion-card relative flex h-[236px] flex-col justify-between overflow-hidden rounded-2xl border bg-card p-6 sm:h-[224px] sm:p-7 lg:col-span-8 xl:col-span-9"
      @mouseenter="isHovered = true"
      @mousemove="handleHeroMouseMove"
      @mouseleave="handleHeroMouseLeave"
    >
      <DashboardWelcomeHeroLottie :parallax-x="parallaxX" :parallax-y="parallaxY" />

      <div class="relative z-10 flex flex-1 items-center justify-between gap-6">
        <div class="flex min-w-0 max-w-xl flex-1 flex-col justify-between gap-3">
          <div class="flex h-[112px] flex-col justify-center overflow-hidden sm:h-[108px]">
            <Transition name="hero-text" mode="out-in">
              <div :key="activeSlide.key" class="min-w-0 space-y-1.5">
                <p class="h-4 truncate text-[11px] leading-4 font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  {{ activeSlide.eyebrow }}
                </p>
                <h1 class="line-clamp-2 text-2xl font-bold tracking-tight text-foreground sm:text-[28px] sm:leading-[1.18]">
                  {{ activeSlide.headline }}
                </h1>
                <p class="h-5 truncate text-sm leading-5 text-muted-foreground">
                  {{ activeSlide.subtitle }}
                </p>
              </div>
            </Transition>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-0.5">
            <Button variant="outline" size="sm" class="pressable bg-background/80 backdrop-blur-sm" as-child>
              <NuxtLink to="/admin/payments">
                <Icon name="i-lucide-credit-card" class="mr-2 size-4" />
                {{ t('dashboard.managePayments') }}
              </NuxtLink>
            </Button>
            <Button size="sm" class="pressable" as-child>
              <NuxtLink to="/admin/announcements">
                <Icon name="i-lucide-megaphone" class="mr-2 size-4" />
                {{ t('dashboard.postAnnouncement') }}
              </NuxtLink>
            </Button>

            <div class="ml-1 flex items-center gap-1.5" role="tablist" aria-label="Dashboard highlights">
              <button
                v-for="(slide, idx) in heroSlides"
                :key="slide.key"
                type="button"
                role="tab"
                :aria-selected="activeSlideIdx === idx"
                :aria-label="slide.eyebrow"
                class="motion-pill h-1.5 rounded-full"
                :class="activeSlideIdx === idx ? 'w-5 bg-primary' : 'w-1.5 bg-foreground/20 hover:bg-foreground/40'"
                @click="activeSlideIdx = idx"
              />
            </div>
          </div>
        </div>

        <div class="hidden h-[76px] w-[200px] shrink-0 items-center overflow-hidden xl:flex">
          <Transition name="hero-text" mode="out-in">
            <blockquote :key="activeSlide.key" class="line-clamp-3 text-xs leading-relaxed font-medium text-foreground/85">
              “{{ activeSlide.quote }}”
            </blockquote>
          </Transition>
        </div>
      </div>
    </section>

    <!-- Right: Compact 3-Week Calendar Card -->
    <section class="motion-card flex flex-col justify-between rounded-2xl border bg-card p-5 lg:col-span-4 xl:col-span-3">
      <div class="flex items-center justify-between gap-2">
        <button
          type="button"
          class="pressable inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          :title="isOffsetFromToday ? 'Jump to today' : undefined"
          @click="resetCalendarToToday"
        >
          <span>{{ monthYearLabel }}</span>
          <Icon v-if="isOffsetFromToday" name="i-lucide-rotate-ccw" class="size-3.5 text-primary" />
        </button>

        <div class="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous 3 weeks"
            class="pressable grid size-7 place-items-center rounded-lg border bg-background/70 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            @click="shiftCalendar(-21)"
          >
            <Icon name="i-lucide-chevron-left" class="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Next 3 weeks"
            class="pressable grid size-7 place-items-center rounded-lg border bg-background/70 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            @click="shiftCalendar(21)"
          >
            <Icon name="i-lucide-chevron-right" class="size-3.5" />
          </button>
        </div>
      </div>

      <div class="mt-3 space-y-1.5 overflow-hidden">
        <div class="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
          <span v-for="dayName in WEEKDAYS_SHORT" :key="dayName">{{ dayName }}</span>
        </div>

        <Transition :name="calendarDirection > 0 ? 'slide-left' : 'slide-right'" mode="out-in">
          <div :key="anchorDate" class="grid grid-cols-7 gap-1">
            <HoverCard
              v-for="day in calendarDays"
              :key="day.iso"
              :open-delay="120"
              :close-delay="80"
            >
              <HoverCardTrigger as-child>
                <NuxtLink
                  :to="`/admin/timetable?date=${day.iso}&view=day`"
                  :aria-current="day.isToday ? 'date' : undefined"
                  class="pressable relative mx-auto flex size-8 flex-col items-center justify-center rounded-full text-xs tabular-nums transition-colors duration-150"
                  :class="[
                    day.isToday
                      ? 'bg-primary font-semibold text-primary-foreground shadow-sm'
                      : day.inMonth
                        ? 'font-medium text-foreground hover:bg-muted'
                        : 'text-muted-foreground/45 hover:bg-muted/60',
                  ]"
                  @mouseenter="prefetchRouteData('/admin/timetable')"
                  @focus="prefetchRouteData('/admin/timetable')"
                >
                  <span>{{ day.dayLabel }}</span>
                  <span
                    v-if="day.hasClasses"
                    class="absolute bottom-1 size-1 rounded-full"
                    :class="day.isToday ? 'bg-primary-foreground/85' : 'bg-primary/60'"
                  />
                </NuxtLink>
              </HoverCardTrigger>

              <HoverCardContent side="top" align="center" :side-offset="8" class="w-60 p-3">
                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-2 border-b pb-1.5">
                    <span class="text-xs font-semibold text-foreground">{{ day.fullDateLabel }}</span>
                    <span class="text-[11px] text-muted-foreground tabular-nums">
                      {{
                        day.items.length > 0
                          ? (locale === 'km' ? `${day.items.length} កាលវិភាគ` : `${day.items.length} item${day.items.length === 1 ? '' : 's'}`)
                          : (locale === 'km' ? 'ទំនេរ' : 'Free')
                      }}
                    </span>
                  </div>

                  <div v-if="day.items.length > 0" class="space-y-1.5">
                    <div
                      v-for="item in day.items.slice(0, 4)"
                      :key="item.id"
                      class="flex items-center justify-between gap-2 text-xs"
                      :class="item.cancelled ? 'opacity-60' : ''"
                    >
                      <div class="flex min-w-0 items-center gap-1.5">
                        <span class="size-1.5 shrink-0 rounded-full" :class="previewDotClass(item)" />
                        <span class="truncate font-medium text-foreground" :class="item.cancelled ? 'line-through' : ''">
                          {{ item.title }}
                        </span>
                      </div>
                      <span class="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        {{ item.time }}
                      </span>
                    </div>
                    <p v-if="day.items.length > 4" class="text-[11px] text-muted-foreground">
                      +{{ day.items.length - 4 }} {{ locale === 'km' ? 'ទៀត' : 'more' }}
                    </p>
                  </div>

                  <p v-else class="text-xs text-muted-foreground">
                    {{ locale === 'km' ? 'គ្មានថ្នាក់ ឬព្រឹត្តិការណ៍ថ្ងៃនេះទេ។' : 'No classes or events scheduled.' }}
                  </p>

                  <NuxtLink
                    :to="`/admin/timetable?date=${day.iso}&view=day`"
                    class="group flex items-center justify-between border-t pt-1.5 text-[11px] font-medium text-primary hover:underline"
                  >
                    <span>{{ locale === 'km' ? 'បើកកាលវិភាគថ្ងៃនេះ' : 'Open day in timetable' }}</span>
                    <Icon name="i-lucide-arrow-right" class="motion-icon-nudge size-3" />
                  </NuxtLink>
                </div>
              </HoverCardContent>
            </HoverCard>
          </div>
        </Transition>
      </div>
    </section>
  </div>
</template>
