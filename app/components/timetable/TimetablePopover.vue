<script setup lang="ts">
import type { TimetableOccurrence } from '#shared/types/domain'
import { formatClockTime, JS_DOW_TO_CLASS_DAY } from '#shared/utils/classSchedule'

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
  viewMaterials: [classId: string]
}>()

const { t } = useLocale()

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
</script>

<template>
  <Dialog :open="Boolean(occurrence)" @update:open="val => { if (!val) emit('close') }">
    <DialogContent v-if="occurrence" class="sm:max-w-md">
      <DialogHeader class="space-y-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <Badge v-if="occurrence.kind === 'class'" variant="secondary" class="gap-1 text-[11px]">
            <Icon name="i-lucide-lock" class="size-3" />
            {{ t('timetable.classTag') }}
          </Badge>
          <Badge v-else variant="outline" class="gap-1 text-[11px]">
            <Icon name="i-lucide-shield" class="size-3" />
            {{ t('timetable.privateTag') }}
          </Badge>

          <Badge v-if="occurrence.grade" variant="outline" class="text-[11px]">
            {{ occurrence.grade }}
          </Badge>

          <Badge
            v-if="!readonly && (occurrence.unpaidCount ?? 0) > 0"
            variant="destructive"
            class="text-[11px]"
          >
            {{ t('timetable.unpaidBadge', { count: occurrence.unpaidCount! }) }}
          </Badge>

          <Badge
            v-if="occurrence.hasConflict"
            class="border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px]"
            variant="outline"
          >
            <Icon name="i-lucide-alert-triangle" class="mr-1 size-3" />
            {{ t('timetable.conflictBadge') }}
          </Badge>
        </div>

        <DialogTitle class="text-lg leading-snug">
          {{ occurrence.title }}
        </DialogTitle>

        <DialogDescription class="text-xs">
          {{ formatClockTime(occurrence.startTime) }} – {{ formatClockTime(occurrence.endTime) }} · {{ repeatSummary }}
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-3 text-sm">
        <div
          v-if="occurrence.hasConflict"
          class="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
        >
          <Icon name="i-lucide-alert-triangle" class="mt-0.5 size-4 shrink-0" />
          <span>{{ t('timetable.conflictHint') }}</span>
        </div>

        <div v-if="occurrence.kind === 'class'" class="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs">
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
          <p v-if="!readonly" class="border-t pt-2 text-[11px] text-muted-foreground">
            {{ t('timetable.classLockedHint') }}
          </p>
        </div>

        <div v-if="occurrence.note" class="rounded-lg border bg-muted/20 p-3 text-xs leading-relaxed text-foreground whitespace-pre-wrap">
          {{ occurrence.note }}
        </div>
      </div>

      <DialogFooter class="flex-wrap gap-2 pt-1">
        <template v-if="readonly">
          <Button variant="outline" class="pressable" @click="emit('close')">
            {{ t('common.close') }}
          </Button>
          <Button
            v-if="occurrence.kind === 'class'"
            class="pressable"
            @click="emit('viewMaterials', occurrence.sourceId)"
          >
            <Icon name="i-lucide-folder-open" class="mr-1.5 size-4" />
            {{ t('timetable.viewMaterials') }}
          </Button>
        </template>

        <template v-else-if="occurrence.kind === 'class'">
          <Button variant="outline" as-child class="pressable">
            <NuxtLink to="/admin/classes" @click="emit('close')">
              <Icon name="i-lucide-external-link" class="mr-1.5 size-4" />
              {{ t('timetable.openInClasses') }}
            </NuxtLink>
          </Button>
          <Button class="pressable" @click="emit('editClass', occurrence)">
            <Icon name="i-lucide-pencil" class="mr-1.5 size-4" />
            {{ t('timetable.editClass') }}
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
    </DialogContent>
  </Dialog>
</template>
