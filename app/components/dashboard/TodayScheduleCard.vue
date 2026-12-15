<script setup lang="ts">
import type { AdminSummaryDTO, ClassPerformanceDTO, GradeDistributionDTO, LibraryPulseDTO, ScheduleSlotDTO } from '#shared/types/domain'
import { WEEKDAYS_SHORT } from '#shared/constants/content'

const props = defineProps<{
  slots: ScheduleSlotDTO[]
  classes: ClassPerformanceDTO[]
  grades: GradeDistributionDTO[]
  libraryPulse: LibraryPulseDTO
  announcement: AdminSummaryDTO['latestAnnouncement']
}>()

const { t } = useLocale()
const { formatDate, formatTime } = useFormatters()

const todayWeekday = new Date().getDay()
const selectedDay = ref(todayWeekday)

const slotsForSelectedDay = computed(() =>
  props.slots.filter(s => s.weekday === selectedDay.value),
)

const activeGrades = computed(() =>
  props.grades.filter(g => g.studentCount > 0 || g.documentCount > 0),
)
</script>

<template>
  <Card class="flex h-full flex-col">
    <CardHeader class="flex flex-row items-center justify-between gap-2 pb-3">
      <CardTitle class="text-base font-semibold">
        {{ t('dashboard.teachingSchedule') }}
      </CardTitle>
      <Button variant="ghost" size="sm" class="h-8 text-xs text-muted-foreground" as-child>
        <NuxtLink to="/admin/announcements">
          Edit
        </NuxtLink>
      </Button>
    </CardHeader>

    <CardContent class="flex flex-1 flex-col justify-between gap-5">
      <div class="space-y-3">
        <!-- Weekday switcher -->
        <div class="grid grid-cols-7 gap-1 rounded-lg bg-muted/50 p-1">
          <button
            v-for="(label, idx) in WEEKDAYS_SHORT"
            :key="label"
            type="button"
            class="relative rounded-md py-1.5 text-center text-xs transition-colors"
            :class="selectedDay === idx ? 'bg-background font-semibold text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
            @click="selectedDay = idx"
          >
            {{ label }}
            <span
              v-if="idx === todayWeekday"
              class="mx-auto mt-0.5 block size-1 rounded-full bg-primary"
            />
          </button>
        </div>

        <!-- Slots or class times -->
        <div v-if="slotsForSelectedDay.length > 0" class="divide-y">
          <div
            v-for="slot in slotsForSelectedDay"
            :key="slot.id"
            class="flex items-center justify-between py-2 text-sm first:pt-0 last:pb-0"
          >
            <span class="font-medium tabular-nums">{{ formatTime(slot.start_time) }} – {{ formatTime(slot.end_time) }}</span>
            <span v-if="slot.room" class="text-xs text-muted-foreground">{{ slot.room }}</span>
          </div>
        </div>

        <div v-else class="space-y-1.5 py-1 text-xs text-muted-foreground">
          <p>{{ t('dashboard.noSlotsDay') }}</p>
          <div v-if="classes.length > 0" class="divide-y">
            <NuxtLink
              v-for="cls in classes.slice(0, 4)"
              :key="cls.classId"
              :to="`/admin/students?classId=${cls.classId}`"
              class="flex items-center justify-between py-1.5 transition-colors hover:text-primary"
            >
              <span class="font-medium text-foreground">{{ [cls.subject, cls.grade].filter(Boolean).join(' · ') }}</span>
              <span class="tabular-nums">{{ cls.scheduleTime }}</span>
            </NuxtLink>
          </div>
        </div>
      </div>

      <!-- Grade 7–12 & Library summary -->
      <div class="space-y-3 border-t pt-3.5 text-xs">
        <div class="flex items-center justify-between text-muted-foreground">
          <span class="font-medium text-foreground">Grades &amp; Library</span>
          <NuxtLink to="/admin/documents" class="hover:text-foreground hover:underline tabular-nums">
            {{ libraryPulse.totalDocuments }} docs · {{ libraryPulse.totalFolders }} folders
          </NuxtLink>
        </div>

        <div v-if="activeGrades.length > 0" class="flex flex-wrap gap-1.5">
          <NuxtLink
            v-for="g in activeGrades"
            :key="g.grade"
            :to="g.grade === 'Unassigned' ? '/admin/students?classId=none&status=active' : `/admin/documents?grade=${encodeURIComponent(g.grade)}`"
            class="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors hover:bg-muted"
          >
            <span class="font-medium text-foreground">{{ g.grade }}</span>
            <span class="text-muted-foreground tabular-nums">{{ g.studentCount }}s · {{ g.documentCount }}d</span>
          </NuxtLink>
        </div>

        <div v-if="announcement" class="flex items-center justify-between gap-2 border-t pt-2.5 text-muted-foreground">
          <NuxtLink to="/admin/announcements" class="truncate hover:text-foreground hover:underline">
            {{ announcement.title }}
          </NuxtLink>
          <span class="shrink-0 text-[11px]">{{ formatDate(announcement.created_at) }}</span>
        </div>
      </div>
    </CardContent>
  </Card>
</template>
