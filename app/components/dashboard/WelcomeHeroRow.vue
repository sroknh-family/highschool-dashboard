<script setup lang="ts">
import type { AdminSummaryDTO, ClassPerformanceDTO, ScheduleSlotDTO } from '#shared/types/domain'
import { WEEKDAYS_SHORT } from '#shared/constants/content'
import { CLASS_DAY_TO_JS_DOW, tryParseClassSchedule } from '#shared/utils/classSchedule'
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
const { formatMoney } = useFormatters()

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
    en: 'Great teaching turns daily effort into lasting confidence.',
    km: 'ការបង្រៀនដ៏ល្អប្រែការខិតខំប្រចាំថ្ងៃទៅជាទំនុកចិត្តដ៏យូរអង្វែង។',
  },
  {
    en: 'Small progress each day builds extraordinary results.',
    km: 'វឌ្ឍនភាពតូចៗរាល់ថ្ងៃបង្កើតលទ្ធផលដ៏អស្ចារ្យ។',
  },
  {
    en: 'Every clear explanation lights up a student’s path.',
    km: 'ការពន្យល់ច្បាស់លាស់នីមួយៗបំភ្លឺផ្លូវរបស់សិស្ស។',
  },
  {
    en: 'Consistency in the classroom creates breakthroughs tomorrow.',
    km: 'ភាពទៀងទាត់ក្នុងថ្នាក់រៀនបង្កើតភាពជោគជ័យនៅថ្ងៃស្អែក។',
  },
  {
    en: 'Curiosity grows fastest where students feel encouraged.',
    km: 'ការចង់ដឹងចង់ឃើញរីកចម្រើនលឿនបំផុតនៅពេលសិស្សទទួលបានការលើកទឹកចិត្ត។',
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
        ? `សូមបង្រៀនដោយភាពរីករាយថ្ងៃនេះ, ${teacherName.value}`
        : `Let’s inspire great learning today, ${teacherName.value}`,
      subtitle: isKm
        ? `នេះជាទិដ្ឋភាពសង្ខេបសម្រាប់ ${schoolName.value} ថ្ងៃនេះ។`
        : `Here’s what’s happening at ${schoolName.value}.`,
      quote: quoteFor(0),
    },
    {
      key: 'classroom',
      eyebrow: isKm ? 'សកម្មភាពថ្នាក់រៀនថ្ងៃនេះ' : 'TODAY’S CLASSROOM PULSE',
      headline: isKm
        ? `${todayClassesCount.value} ថ្នាក់ថ្ងៃនេះ · សិស្សសកម្ម ${activeStudents} នាក់`
        : `${todayClassesCount.value} class${todayClassesCount.value === 1 ? '' : 'es'} today · ${activeStudents} active students`,
      subtitle: pendingApprovals > 0
        ? (isKm
            ? `មានសំណើរង់ចាំការអនុម័ត ${pendingApprovals} ករណី។`
            : `${pendingApprovals} pending approval${pendingApprovals === 1 ? '' : 's'} waiting for review.`)
        : (isKm
            ? 'គ្មានសំណើរង់ចាំការអនុម័តទេ — ថ្នាក់រៀនដំណើរការរលូន។'
            : 'All enrollment approvals are up to date.'),
      quote: quoteFor(1),
    },
    {
      key: 'tuition',
      eyebrow: isKm ? `ការប្រមូលថ្លៃសិក្សា (${currentMonth})` : `MONTHLY TUITION PULSE (${currentMonth})`,
      headline: isKm
        ? `ប្រមូលថ្លៃសិក្សាបាន ${collectionRate}% ក្នុងខែនេះ`
        : `${collectionRate}% of monthly tuition collected`,
      subtitle: alertCount > 0
        ? (isKm
            ? `សិស្ស ${alertCount} នាក់នៅសល់ទឹកប្រាក់ ${formatMoney(remainingAmount, 'USD')}។`
            : `${alertCount} student${alertCount === 1 ? '' : 's'} with ${formatMoney(remainingAmount, 'USD')} remaining.`)
        : (isKm
            ? 'សិស្សទាំងអស់បានបង់ថ្លៃសិក្សាខែនេះរួចរាល់។'
            : 'All caught up on tuition balances for this month.'),
      quote: quoteFor(2),
    },
  ]
})

const activeSlideIdx = ref(0)
const isHovered = ref(false)
const prefersReducedMotion = ref(false)

onMounted(() => {
  prefersReducedMotion.value = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
})

const activeSlide = computed(() => heroSlides.value[activeSlideIdx.value % heroSlides.value.length] ?? heroSlides.value[0]!)

useIntervalFn(() => {
  if (isHovered.value || prefersReducedMotion.value)
    return
  if (typeof document !== 'undefined' && document.hidden)
    return
  activeSlideIdx.value = (activeSlideIdx.value + 1) % heroSlides.value.length
}, 6_500)

const anchorDate = ref<string>(todayIso.value)
const isOffsetFromToday = computed(() => anchorDate.value !== todayIso.value)

const monthYearLabel = computed(() => {
  return new Intl.DateTimeFormat(locale.value === 'km' ? 'km-KH' : 'en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${anchorDate.value}T00:00:00Z`))
})

const activeTeachingWeekdays = computed(() => {
  const set = new Set<number>()
  for (const slot of props.slots) {
    set.add(slot.weekday)
  }
  for (const cls of props.classes) {
    const parsed = tryParseClassSchedule(cls.scheduleTime)
    if (!parsed)
      continue
    for (const day of parsed.days) {
      const dow = CLASS_DAY_TO_JS_DOW[day]
      if (dow !== undefined)
        set.add(dow)
    }
  }
  return set
})

const calendarDays = computed(() => {
  const anchorDow = schoolWeekday(anchorDate.value)
  const currentWeekStart = offsetSchoolDate(anchorDate.value, -anchorDow)
  const gridStart = offsetSchoolDate(currentWeekStart, -7)
  const anchorMonth = anchorDate.value.slice(0, 7)

  return Array.from({ length: 21 }, (_, idx) => {
    const iso = offsetSchoolDate(gridStart, idx)
    const dow = schoolWeekday(iso)
    return {
      iso,
      dayLabel: iso.slice(8, 10),
      isToday: iso === todayIso.value,
      inMonth: iso.slice(0, 7) === anchorMonth,
      hasClasses: activeTeachingWeekdays.value.has(dow),
    }
  })
})

function shiftCalendar(days: number) {
  anchorDate.value = offsetSchoolDate(anchorDate.value, days)
}

function resetCalendarToToday() {
  anchorDate.value = todayIso.value
}
</script>

<template>
  <div class="grid gap-4 lg:grid-cols-12">
    <!-- Left: Greeting Hero Banner with Lottie background & dynamic rotating text -->
    <section
      class="relative flex min-h-[204px] flex-col justify-between overflow-hidden rounded-2xl border bg-card p-6 sm:p-7 lg:col-span-8 xl:col-span-9"
      @mouseenter="isHovered = true"
      @mouseleave="isHovered = false"
    >
      <DashboardWelcomeHeroLottie />

      <div class="relative z-10 flex flex-1 items-center justify-between gap-6">
        <div class="max-w-xl space-y-3">
          <Transition name="fade-swap" mode="out-in">
            <div :key="activeSlide.key" class="space-y-1.5">
              <p class="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                {{ activeSlide.eyebrow }}
              </p>
              <h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-[28px] sm:leading-[1.18]">
                {{ activeSlide.headline }}
              </h1>
              <p class="text-sm text-muted-foreground">
                {{ activeSlide.subtitle }}
              </p>
            </div>
          </Transition>

          <div class="flex flex-wrap items-center gap-2 pt-1">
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
                class="h-1.5 rounded-full transition-all duration-300"
                :class="activeSlideIdx === idx ? 'w-5 bg-primary' : 'w-1.5 bg-foreground/20 hover:bg-foreground/40'"
                @click="activeSlideIdx = idx"
              />
            </div>
          </div>
        </div>

        <Transition name="fade-swap" mode="out-in">
          <blockquote :key="activeSlide.key" class="hidden max-w-[190px] shrink-0 text-xs leading-relaxed font-medium text-foreground/85 xl:block">
            “{{ activeSlide.quote }}”
          </blockquote>
        </Transition>
      </div>
    </section>

    <!-- Right: Compact 3-Week Calendar Card -->
    <section class="flex flex-col justify-between rounded-2xl border bg-card p-5 lg:col-span-4 xl:col-span-3">
      <div class="flex items-center justify-between gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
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
            class="grid size-7 place-items-center rounded-lg border bg-background/70 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            @click="shiftCalendar(-21)"
          >
            <Icon name="i-lucide-chevron-left" class="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Next 3 weeks"
            class="grid size-7 place-items-center rounded-lg border bg-background/70 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            @click="shiftCalendar(21)"
          >
            <Icon name="i-lucide-chevron-right" class="size-3.5" />
          </button>
        </div>
      </div>

      <div class="mt-3 space-y-1.5">
        <div class="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
          <span v-for="dayName in WEEKDAYS_SHORT" :key="dayName">{{ dayName }}</span>
        </div>

        <div class="grid grid-cols-7 gap-1">
          <NuxtLink
            v-for="day in calendarDays"
            :key="day.iso"
            :to="`/admin/timetable?date=${day.iso}&view=day`"
            :aria-current="day.isToday ? 'date' : undefined"
            class="relative mx-auto flex size-8 flex-col items-center justify-center rounded-full text-xs tabular-nums transition-colors"
            :class="[
              day.isToday
                ? 'bg-primary font-semibold text-primary-foreground shadow-sm'
                : day.inMonth
                  ? 'font-medium text-foreground hover:bg-muted'
                  : 'text-muted-foreground/45 hover:bg-muted/60',
            ]"
          >
            <span>{{ day.dayLabel }}</span>
            <span
              v-if="day.hasClasses"
              class="absolute bottom-1 size-1 rounded-full"
              :class="day.isToday ? 'bg-primary-foreground/85' : 'bg-primary/60'"
            />
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>
