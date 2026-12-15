<script setup lang="ts">
import type { ClassPerformanceDTO, LibraryPulseDTO, ScheduleSlotDTO } from '#shared/types/domain'
import { WEEKDAYS_SHORT } from '#shared/constants/content'

const props = defineProps<{
  slots: ScheduleSlotDTO[]
  classes: ClassPerformanceDTO[]
  libraryPulse: LibraryPulseDTO
}>()

const { t } = useLocale()
const { formatTime } = useFormatters()

const todayWeekday = new Date().getDay()
const selectedDay = ref(todayWeekday)

const slotsForSelectedDay = computed(() =>
  props.slots.filter(s => s.weekday === selectedDay.value),
)

const slotCountByDay = computed(() => {
  const counts = new Map<number, number>()
  for (const slot of props.slots) {
    counts.set(slot.weekday, (counts.get(slot.weekday) ?? 0) + 1)
  }
  return counts
})
</script>

<template>
  <Card class="motion-card flex h-full flex-col">
    <CardHeader class="flex flex-row items-center justify-between gap-2 pb-3">
      <div>
        <CardTitle class="text-base">
          {{ t('dashboard.teachingSchedule') }}
        </CardTitle>
        <CardDescription>
          {{ t('dashboard.teachingScheduleDesc') }}
        </CardDescription>
      </div>
      <Button variant="ghost" size="sm" as-child>
        <NuxtLink to="/admin/announcements">
          <Icon name="i-lucide-calendar-cog" class="size-4" />
        </NuxtLink>
      </Button>
    </CardHeader>

    <CardContent class="flex flex-1 flex-col justify-between gap-4">
      <div class="space-y-3">
        <!-- Weekday pills -->
        <div class="grid grid-cols-7 gap-1">
          <button
            v-for="(label, idx) in WEEKDAYS_SHORT"
            :key="label"
            type="button"
            class="relative flex flex-col items-center rounded-lg border px-1 py-1.5 text-xs transition-colors"
            :class="selectedDay === idx ? 'border-primary bg-primary/10 font-semibold text-primary' : 'hover:bg-muted'"
            @click="selectedDay = idx"
          >
            <span>{{ label }}</span>
            <span
              v-if="slotCountByDay.get(idx)"
              class="mt-0.5 text-[10px] leading-none tabular-nums"
            >
              {{ slotCountByDay.get(idx) }}
            </span>
            <span
              v-if="idx === todayWeekday"
              class="absolute top-1 right-1 size-1.5 rounded-full bg-emerald-500"
              title="Today"
            />
          </button>
        </div>

        <!-- Slots for chosen weekday -->
        <div v-if="slotsForSelectedDay.length > 0" class="space-y-2">
          <div
            v-for="slot in slotsForSelectedDay"
            :key="slot.id"
            class="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs"
          >
            <div class="flex items-center gap-2 font-medium tabular-nums">
              <Icon name="i-lucide-clock" class="size-3.5 text-primary" />
              <span>{{ formatTime(slot.start_time) }} – {{ formatTime(slot.end_time) }}</span>
            </div>
            <Badge v-if="slot.room" variant="outline" class="text-[11px]">
              {{ slot.room }}
            </Badge>
          </div>
        </div>

        <div v-else class="space-y-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
          <p>{{ t('dashboard.noSlotsDay') }}</p>
          <div v-if="classes.length > 0" class="flex flex-wrap gap-1.5 pt-1">
            <Badge
              v-for="cls in classes.slice(0, 4)"
              :key="cls.classId"
              variant="outline"
              class="font-normal"
            >
              {{ cls.subject }}: {{ cls.scheduleTime }}
            </Badge>
          </div>
        </div>
      </div>

      <!-- Library Pulse & Quick Actions -->
      <div class="space-y-3 border-t pt-3.5">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {{ t('dashboard.libraryPulse') }}
          </span>
          <NuxtLink to="/library" class="text-xs font-medium text-primary hover:underline">
            Public Library
          </NuxtLink>
        </div>

        <div class="grid grid-cols-3 gap-2 text-center">
          <NuxtLink to="/admin/documents" class="rounded-lg border bg-muted/30 p-2 transition-colors hover:border-primary/40">
            <p class="text-base font-bold tabular-nums">
              {{ libraryPulse.totalDocuments }}
            </p>
            <p class="text-[11px] text-muted-foreground">
              Documents
            </p>
          </NuxtLink>
          <NuxtLink to="/admin/documents" class="rounded-lg border bg-muted/30 p-2 transition-colors hover:border-primary/40">
            <p class="text-base font-bold text-primary tabular-nums">
              {{ libraryPulse.publicDocuments }}
            </p>
            <p class="text-[11px] text-muted-foreground">
              {{ t('documents.public') }}
            </p>
          </NuxtLink>
          <NuxtLink to="/admin/documents" class="rounded-lg border bg-muted/30 p-2 transition-colors hover:border-primary/40">
            <p class="text-base font-bold tabular-nums">
              {{ libraryPulse.totalFolders }}
            </p>
            <p class="text-[11px] text-muted-foreground">
              Folders
            </p>
          </NuxtLink>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" class="h-7 flex-1 text-xs" as-child>
            <NuxtLink to="/admin/students">
              {{ t('nav.students') }}
            </NuxtLink>
          </Button>
          <Button size="sm" variant="outline" class="h-7 flex-1 text-xs" as-child>
            <NuxtLink to="/admin/classes">
              {{ t('nav.classes') }}
            </NuxtLink>
          </Button>
          <Button size="sm" variant="outline" class="h-7 flex-1 text-xs" as-child>
            <NuxtLink to="/admin/documents">
              {{ t('nav.documents') }}
            </NuxtLink>
          </Button>
        </div>
      </div>
    </CardContent>
  </Card>
</template>
