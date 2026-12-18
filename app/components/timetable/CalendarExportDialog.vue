<script setup lang="ts">
import type {
  AnnouncementDTO,
  ClassDTO,
  ClassSessionOverrideDTO,
  TimetableEventDTO,
} from '#shared/types/domain'
import { buildFullScheduleIcs } from '#shared/utils/icsExport'
import { toast } from 'vue-sonner'
import { downloadIcsFile } from '~/utils/calendarDownload'

const props = withDefaults(defineProps<{
  open: boolean
  classes: ReadonlyArray<ClassDTO>
  overrides?: ReadonlyArray<ClassSessionOverrideDTO>
  announcements?: ReadonlyArray<AnnouncementDTO>
  customEvents?: ReadonlyArray<TimetableEventDTO>
  isAdmin?: boolean
  referenceDate?: string
  calendarName?: string
}>(), {
  overrides: () => [],
  announcements: () => [],
  customEvents: () => [],
  isAdmin: false,
  referenceDate: undefined,
  calendarName: 'Sroknh Family Schedule',
})

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const { t } = useLocale()
const includePrivateBlocks = ref(false)

watch(() => props.open, (isOpen) => {
  if (isOpen)
    includePrivateBlocks.value = false
})

const icsResult = computed(() => buildFullScheduleIcs({
  classes: props.classes,
  overrides: props.overrides,
  announcements: props.announcements,
  customEvents: props.isAdmin && includePrivateBlocks.value ? props.customEvents : [],
  calendarName: props.calendarName,
  referenceDate: props.referenceDate,
}))

function handleDownloadIcs() {
  if (icsResult.value.eventCount === 0) {
    toast.error(t('timetable.exportEmptyError'))
    return
  }

  const filename = props.isAdmin
    ? 'sroknh-teacher-timetable.ics'
    : 'sroknh-student-schedule.ics'
  downloadIcsFile(icsResult.value.content, filename)
  toast.success(t('timetable.exportSuccessToast'))
  emit('update:open', false)
}
</script>

<template>
  <Dialog :open="open" @update:open="val => emit('update:open', val)">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <Icon name="i-lucide-calendar-arrow-down" class="size-5 text-primary" />
          {{ t('timetable.exportTitle') }}
        </DialogTitle>
        <DialogDescription>
          {{ t('timetable.exportDesc') }}
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-3 py-1">
        <div class="flex items-center justify-between rounded-lg border bg-muted/25 px-3 py-2 text-xs">
          <Transition name="fade-swap" mode="out-in">
            <span :key="icsResult.eventCount" class="font-medium text-foreground">
              {{ t('timetable.exportSummary', { count: icsResult.eventCount }) }}
            </span>
          </Transition>
          <Badge variant="secondary" class="font-mono text-[11px]">
            .ICS
          </Badge>
        </div>

        <label v-if="isAdmin && customEvents.length > 0" class="motion-row flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm">
          <Checkbox v-model="includePrivateBlocks" />
          <span>{{ t('timetable.includePrivateBlocks') }}</span>
          <Badge variant="outline" class="ml-auto text-[11px]">
            {{ customEvents.length }}
          </Badge>
        </label>

        <MotionReveal :delay="40" variant="up" class="rounded-lg border bg-card p-3 space-y-2">
          <div class="flex items-center gap-2 text-sm font-medium">
            <Icon name="i-lucide-smartphone" class="size-4 text-primary" />
            <span>{{ t('timetable.exportAppleTitle') }}</span>
          </div>
          <p class="text-xs leading-relaxed text-muted-foreground">
            {{ t('timetable.exportAppleHint') }}
          </p>
        </MotionReveal>

        <MotionReveal :delay="80" variant="up" class="rounded-lg border bg-card p-3 space-y-2">
          <div class="flex items-center gap-2 text-sm font-medium">
            <Icon name="i-lucide-calendar-plus" class="size-4 text-emerald-600 dark:text-emerald-400" />
            <span>{{ t('timetable.exportGoogleTitle') }}</span>
          </div>
          <p class="text-xs leading-relaxed text-muted-foreground">
            {{ t('timetable.exportGoogleHint') }}
          </p>
        </MotionReveal>
      </div>

      <DialogFooter class="gap-2 sm:justify-between">
        <Button type="button" variant="outline" class="pressable" @click="emit('update:open', false)">
          {{ t('common.close') }}
        </Button>
        <Button type="button" class="pressable" :disabled="icsResult.eventCount === 0" @click="handleDownloadIcs">
          <Icon name="i-lucide-download" class="mr-1.5 size-4" />
          {{ t('timetable.exportAppleBtn') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
