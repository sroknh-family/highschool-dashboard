<script setup lang="ts">
import type { TimetableOccurrence } from '#shared/types/domain'
import { formatClockTime, JS_DOW_TO_CLASS_DAY } from '#shared/utils/classSchedule'
import { buildGoogleCalendarUrl, buildSingleOccurrenceIcs } from '#shared/utils/icsExport'
import { toast } from 'vue-sonner'
import { downloadIcsFile } from '~/utils/calendarDownload'

const props = withDefaults(defineProps<{
  occurrence: TimetableOccurrence | null
  readonly?: boolean
}>(), {
  readonly: false,
})

const emit = defineEmits<{
  close: []
  editCustom: [occurrence: TimetableOccurrence]
  deleteCustom: [occurrence: TimetableOccurrence]
  editClass: [occurrence: TimetableOccurrence]
  overrideClass: [occurrence: TimetableOccurrence]
  restoreOverride: [overrideId: string]
  editAnnouncement: [occurrence: TimetableOccurrence]
  viewMaterials: [classId: string]
}>()

const { t } = useLocale()
const { announcementCategoryLabel } = useFormatters()

const repeatSummary = computed(() => {
  const occ = props.occurrence
  if (!occ)
    return ''
  if (occ.isRecurring && occ.repeatDays && occ.repeatDays.length > 0) {
    const names = occ.repeatDays
      .map(d => JS_DOW_TO_CLASS_DAY[d])
      .filter(Boolean)
      .join(', ')
    return t('timetable.everyWeekOn', { days: names })
  }
  return t('timetable.oneOffOn', { date: occ.date })
})

const makeupStatusText = computed(() => {
  const ov = props.occurrence?.override
  if (!ov)
    return ''
  if (ov.status === 'rescheduled' && ov.makeup_date && ov.makeup_start_time && ov.makeup_end_time) {
    return t('timetable.movedTo', {
      date: ov.makeup_date,
      time: `${formatClockTime(ov.makeup_start_time)} – ${formatClockTime(ov.makeup_end_time)}`,
    })
  }
  return t('timetable.savedForMakeup')
})

const googleCalendarUrl = computed(() => {
  const occ = props.occurrence
  if (!occ || occ.cancelled)
    return ''
  return buildGoogleCalendarUrl(occ)
})

function exportSingleApple() {
  const occ = props.occurrence
  if (!occ || occ.cancelled)
    return
  const ics = buildSingleOccurrenceIcs(occ)
  downloadIcsFile(ics, `${occ.title}-${occ.date}.ics`)
  toast.success(t('timetable.exportSuccessToast'))
}
</script>

<template>
  <Dialog :open="Boolean(occurrence)" @update:open="val => { if (!val) emit('close') }">
    <DialogContent v-if="occurrence" class="sm:max-w-md">
      <Transition name="fade-swap" mode="out-in">
        <div :key="occurrence.id" class="space-y-4">
          <DialogHeader class="space-y-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <Badge v-if="occurrence.kind === 'class'" variant="secondary" class="motion-pill gap-1 text-[11px]">
                <Icon name="i-lucide-lock" class="size-3" />
                {{ t('timetable.classTag') }}
              </Badge>
              <Badge v-else-if="occurrence.kind === 'makeup'" variant="default" class="motion-pill gap-1 text-[11px]">
                <Icon name="i-lucide-calendar-check" class="size-3" />
                {{ t('timetable.makeupTag') }}
              </Badge>
              <Badge v-else-if="occurrence.kind === 'announcement'" variant="secondary" class="motion-pill gap-1 text-[11px]">
                <Icon name="i-lucide-megaphone" class="size-3" />
                {{ t('timetable.announcementTag') }}
              </Badge>
              <Badge v-else variant="outline" class="motion-pill gap-1 text-[11px]">
                <Icon name="i-lucide-shield" class="size-3" />
                {{ t('timetable.privateTag') }}
              </Badge>

              <Badge v-if="occurrence.cancelled" variant="destructive" class="motion-pill text-[11px]">
                {{ t('timetable.cancelledTag') }}
              </Badge>

              <Badge v-if="occurrence.kind === 'announcement'" variant="outline" class="motion-pill text-[11px]">
                {{ occurrence.audienceLabel || t('timetable.allStudentsTag') }}
              </Badge>
              <Badge v-if="occurrence.kind === 'announcement' && occurrence.announcement" variant="outline" class="motion-pill text-[11px]">
                {{ announcementCategoryLabel(occurrence.announcement.category) }}
              </Badge>

              <Badge v-if="occurrence.grade && occurrence.kind !== 'announcement'" variant="outline" class="motion-pill text-[11px]">
                {{ occurrence.grade }}
              </Badge>

              <Badge
                v-if="!readonly && !occurrence.cancelled && (occurrence.unpaidCount ?? 0) > 0"
                variant="destructive"
                class="motion-pill text-[11px]"
              >
                {{ t('timetable.unpaidBadge', { count: occurrence.unpaidCount! }) }}
              </Badge>

              <Badge
                v-if="occurrence.hasConflict"
                class="motion-pill border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px]"
                variant="outline"
              >
                <Icon name="i-lucide-alert-triangle" class="mr-1 size-3" />
                {{ t('timetable.conflictBadge') }}
              </Badge>
            </div>

            <DialogTitle class="text-lg leading-snug" :class="occurrence.cancelled ? 'line-through text-muted-foreground' : ''">
              {{ occurrence.title }}
            </DialogTitle>

            <DialogDescription class="text-xs">
              {{ formatClockTime(occurrence.startTime) }} – {{ formatClockTime(occurrence.endTime) }} · {{ repeatSummary }}
            </DialogDescription>
          </DialogHeader>

          <div class="space-y-3 text-sm">
            <div
              v-if="occurrence.cancelled && occurrence.override"
              class="space-y-1 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <p class="font-semibold">
                {{ makeupStatusText }}
              </p>
              <p v-if="occurrence.override.reason" class="text-foreground/90">
                {{ occurrence.override.reason }}
              </p>
            </div>

            <div
              v-else-if="occurrence.kind === 'makeup' && occurrence.originalDate"
              class="rounded-lg border border-primary/30 bg-primary/10 p-2.5 text-xs font-medium text-primary"
            >
              {{ t('timetable.fromOriginalDate', { date: occurrence.originalDate }) }}
            </div>

            <div
              v-if="occurrence.hasConflict"
              class="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
            >
              <Icon name="i-lucide-alert-triangle" class="mt-0.5 size-4 shrink-0" />
              <span>{{ t('timetable.conflictHint') }}</span>
            </div>

            <div v-if="occurrence.kind === 'class' || occurrence.kind === 'makeup'" class="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
              <div v-if="occurrence.teacherName" class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">{{ t('timetable.teacherLabel') }}</span>
                <span class="font-medium text-foreground">{{ occurrence.teacherName }}</span>
              </div>
              <div v-if="occurrence.scheduleText" class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">{{ t('timetable.scheduleLabel') }}</span>
                <span class="font-medium text-foreground text-right">{{ occurrence.scheduleText }}</span>
              </div>
              <div v-if="!readonly && occurrence.studentCount !== undefined" class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">{{ t('nav.students') }}</span>
                <span class="font-medium text-foreground tabular-nums">
                  {{ t('timetable.enrolledCount', { count: occurrence.studentCount }) }}
                </span>
              </div>
              <p v-if="!readonly && occurrence.kind === 'class'" class="border-t pt-2 text-[11px] text-muted-foreground">
                {{ t('timetable.classLockedHint') }}
              </p>
            </div>

            <div v-if="occurrence.note && !occurrence.cancelled" class="rounded-lg border bg-muted/20 p-3 text-xs leading-relaxed text-foreground whitespace-pre-wrap">
              <p v-if="occurrence.kind === 'announcement'" class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {{ t('timetable.whatToDo') }}
              </p>
              {{ occurrence.note }}
            </div>

            <div v-if="!occurrence.cancelled" class="rounded-lg border bg-muted/20 p-2.5 space-y-2">
              <p class="text-[11px] font-medium text-muted-foreground">
                {{ t('timetable.saveToPhoneCalendar') }}
              </p>
              <div class="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" size="sm" class="h-8 text-xs pressable" @click="exportSingleApple">
                  <Icon name="i-lucide-smartphone" class="mr-1.5 size-3.5" />
                  {{ t('timetable.addToAppleCalendar') }}
                </Button>
                <Button
                  v-if="googleCalendarUrl"
                  as-child
                  variant="outline"
                  size="sm"
                  class="group h-8 text-xs pressable"
                >
                  <a :href="googleCalendarUrl" target="_blank" rel="noopener noreferrer">
                    <Icon name="i-lucide-calendar-plus" class="motion-icon-nudge mr-1.5 size-3.5" />
                    {{ t('timetable.addToGoogleCalendar') }}
                  </a>
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter class="flex-wrap gap-2 pt-1">
            <template v-if="readonly">
              <Button variant="outline" class="pressable" @click="emit('close')">
                {{ t('common.close') }}
              </Button>
              <Button
                v-if="(occurrence.kind === 'class' || occurrence.kind === 'makeup') && occurrence.classItem"
                class="group pressable"
                @click="emit('viewMaterials', occurrence.classItem.id)"
              >
                <Icon name="i-lucide-folder-open" class="motion-icon-nudge mr-1.5 size-4" />
                {{ t('timetable.viewMaterials') }}
              </Button>
            </template>

            <template v-else-if="occurrence.kind === 'class'">
              <Button
                v-if="occurrence.override"
                variant="outline"
                class="pressable mr-auto text-emerald-700 dark:text-emerald-400"
                @click="emit('restoreOverride', occurrence.override.id)"
              >
                <Icon name="i-lucide-rotate-ccw" class="mr-1.5 size-4" />
                {{ t('timetable.restoreClass') }}
              </Button>
              <Button variant="outline" class="pressable" @click="emit('overrideClass', occurrence)">
                <Icon name="i-lucide-calendar-x" class="mr-1.5 size-4" />
                {{ occurrence.override ? t('timetable.changeMakeup') : t('timetable.cancelOrMakeup') }}
              </Button>
              <Button class="pressable" @click="emit('editClass', occurrence)">
                <Icon name="i-lucide-pencil" class="mr-1.5 size-4" />
                {{ t('timetable.editClass') }}
              </Button>
            </template>

            <template v-else-if="occurrence.kind === 'makeup'">
              <Button
                v-if="occurrence.override"
                variant="outline"
                class="pressable mr-auto text-emerald-700 dark:text-emerald-400"
                @click="emit('restoreOverride', occurrence.override.id)"
              >
                <Icon name="i-lucide-rotate-ccw" class="mr-1.5 size-4" />
                {{ t('timetable.restoreClass') }}
              </Button>
              <Button class="pressable" @click="emit('overrideClass', occurrence)">
                <Icon name="i-lucide-calendar-clock" class="mr-1.5 size-4" />
                {{ t('timetable.changeMakeup') }}
              </Button>
            </template>

            <template v-else-if="occurrence.kind === 'announcement'">
              <Button variant="outline" class="pressable" @click="emit('close')">
                {{ t('common.close') }}
              </Button>
              <Button class="pressable" @click="emit('editAnnouncement', occurrence)">
                <Icon name="i-lucide-pencil" class="mr-1.5 size-4" />
                {{ t('timetable.editAnnouncement') }}
              </Button>
            </template>

            <template v-else>
              <Button variant="destructive" class="pressable mr-auto" @click="emit('deleteCustom', occurrence)">
                <Icon name="i-lucide-trash-2" class="mr-1.5 size-4" />
                {{ t('timetable.deleteBlock') }}
              </Button>
              <Button variant="outline" class="pressable" @click="emit('close')">
                {{ t('common.close') }}
              </Button>
              <Button class="pressable" @click="emit('editCustom', occurrence)">
                <Icon name="i-lucide-pencil" class="mr-1.5 size-4" />
                {{ t('common.edit') }}
              </Button>
            </template>
          </DialogFooter>
        </div>
      </Transition>
    </DialogContent>
  </Dialog>
</template>
