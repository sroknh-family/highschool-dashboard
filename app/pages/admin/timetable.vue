<script setup lang="ts">
import type { CreateTimetableEventInput } from '#shared/schemas/timetable'
import type { ClassDTO, TimetableEventDTO, TimetableOccurrence } from '#shared/types/domain'
import { addDaysToIsoDate, parseLocalIsoDate } from '#shared/utils/timetable'

definePageMeta({
  middleware: 'auth',
})

const { t, locale } = useLocale()
const {
  selectedDate,
  calendarView,
  weekStartIso,
  occurrences,
  unscheduledClasses,
  hasAnyItems,
  pending,
  loadError,
  migrationMissing,
  savingEvent,
  deletingEvent,
  savingClass,
  goPrev,
  goNext,
  goToday,
  setView,
  refreshAll,
  createEvent,
  updateEvent,
  deleteEvent,
  moveOrResizeEvent,
  saveEditedClass,
} = useTimetable()

const selectedOccurrence = ref<TimetableOccurrence | null>(null)
const showEventDialog = ref(false)
const editingEvent = ref<TimetableEventDTO | null>(null)
const draftDate = ref('')
const draftStartTime = ref('16:00')
const draftEndTime = ref('17:00')
const deletingOccurrence = ref<TimetableOccurrence | null>(null)
const editingClass = ref<ClassDTO | null>(null)
const showClassDialog = ref(false)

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

function openCreateDialog(slot?: { date: string, startTime: string, endTime: string }) {
  editingEvent.value = null
  draftDate.value = slot?.date || selectedDate.value
  draftStartTime.value = slot?.startTime || '16:00'
  draftEndTime.value = slot?.endTime || '17:00'
  showEventDialog.value = true
}

function handleEditCustom(occ: TimetableOccurrence) {
  if (!occ.customEvent)
    return
  selectedOccurrence.value = null
  editingEvent.value = occ.customEvent
  draftDate.value = occ.date
  draftStartTime.value = occ.startTime
  draftEndTime.value = occ.endTime
  showEventDialog.value = true
}

function handleRequestDelete(occ: TimetableOccurrence) {
  selectedOccurrence.value = null
  deletingOccurrence.value = occ
}

async function confirmDeleteCustom() {
  if (!deletingOccurrence.value)
    return
  const ok = await deleteEvent(deletingOccurrence.value.sourceId)
  if (ok) {
    deletingOccurrence.value = null
  }
}

async function handleSaveEvent(payload: CreateTimetableEventInput) {
  if (editingEvent.value) {
    const updated = await updateEvent(editingEvent.value.id, payload)
    if (updated) {
      showEventDialog.value = false
      editingEvent.value = null
    }
  }
  else {
    const created = await createEvent(payload)
    if (created) {
      showEventDialog.value = false
    }
  }
}

function handleEditClass(occ: TimetableOccurrence) {
  if (!occ.classItem)
    return
  selectedOccurrence.value = null
  editingClass.value = occ.classItem
  showClassDialog.value = true
}

function handleClassDialogOpenChange(val: boolean) {
  showClassDialog.value = val
  if (!val) {
    editingClass.value = null
  }
}

async function handleSaveClass(payload: {
  subject: string
  grade: string
  group_name: string | null
  teacher_name: string
  schedule_time: string
  price: number
  currency: string
  description: string | null
  active: boolean
}) {
  if (!editingClass.value)
    return
  const ok = await saveEditedClass(editingClass.value.id, payload)
  if (ok) {
    showClassDialog.value = false
    editingClass.value = null
  }
}
</script>

<template>
  <div class="flex h-[calc(100dvh-var(--header-height)-2rem)] min-h-[540px] flex-col gap-3 lg:h-[calc(100dvh-var(--header-height)-3rem)]">
    <!-- Single Unified Toolbar -->
    <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3.5 py-2.5 shadow-xs">
      <div class="flex flex-wrap items-center gap-2 sm:gap-3">
        <h1 class="text-base font-semibold tracking-tight sm:text-lg">
          {{ t('timetable.title') }}
        </h1>

        <div class="flex items-center gap-1">
          <Button variant="outline" size="sm" class="h-8 w-8 p-0" @click="goPrev">
            <Icon name="i-lucide-chevron-left" class="size-4" />
            <span class="sr-only">{{ t('timetable.prev') }}</span>
          </Button>
          <Button variant="outline" size="sm" class="h-8 px-2.5 text-xs font-medium" @click="goToday">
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

      <div class="flex flex-wrap items-center gap-2 sm:gap-3">
        <div class="hidden items-center gap-3 text-xs text-muted-foreground xl:flex">
          <span class="inline-flex items-center gap-1">
            <Icon name="i-lucide-lock" class="size-3.5" />
            {{ t('timetable.legendClasses') }}
          </span>
          <span class="inline-flex items-center gap-1">
            <span class="size-2 rounded-full bg-blue-500" />
            {{ t('timetable.legendPrivate') }}
          </span>
          <span class="inline-flex items-center gap-1">
            <Icon name="i-lucide-alert-triangle" class="size-3.5 text-amber-500" />
            {{ t('timetable.legendConflict') }}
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

        <Button size="sm" class="pressable h-8 px-3 text-xs" @click="openCreateDialog()">
          <Icon name="i-lucide-plus" class="mr-1.5 size-3.5" />
          {{ t('timetable.addBlock') }}
        </Button>
      </div>
    </div>

    <Alert v-if="migrationMissing" variant="destructive" class="shrink-0">
      <Icon name="i-lucide-database-zap" class="size-4" />
      <AlertTitle>Database setup required</AlertTitle>
      <AlertDescription class="text-xs">
        {{ t('timetable.migrationNeeded') }}
      </AlertDescription>
    </Alert>

    <Alert v-else-if="loadError" variant="destructive" class="shrink-0">
      <Icon name="i-lucide-alert-circle" class="size-4" />
      <AlertTitle>Unable to load timetable</AlertTitle>
      <AlertDescription class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span>{{ loadError.message }}</span>
        <Button size="sm" variant="outline" @click="refreshAll">
          {{ t('common.retry') }}
        </Button>
      </AlertDescription>
    </Alert>

    <div v-if="pending && !hasAnyItems" class="flex flex-1 min-h-0 flex-col gap-3 rounded-xl border bg-card p-4">
      <div class="grid grid-cols-7 gap-2">
        <Skeleton v-for="i in 7" :key="i" class="h-10 w-full rounded-md" />
      </div>
      <div class="flex-1 space-y-2 overflow-hidden">
        <Skeleton v-for="r in 8" :key="r" class="h-12 w-full rounded-md" />
      </div>
    </div>

    <template v-else>
      <div
        v-if="!hasAnyItems"
        class="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-muted/30 px-4 py-2.5"
      >
        <div class="flex items-center gap-2.5">
          <Icon name="i-lucide-calendar-plus" class="size-4 shrink-0 text-primary" />
          <div class="text-xs">
            <span class="font-medium text-foreground">{{ t('timetable.emptyTitle') }}</span>
            <span class="ml-1.5 text-muted-foreground">{{ t('timetable.emptyDesc') }}</span>
          </div>
        </div>
        <Button size="sm" variant="outline" class="pressable h-7 px-2.5 text-xs" @click="openCreateDialog()">
          <Icon name="i-lucide-plus" class="mr-1 size-3.5" />
          {{ t('timetable.addFirstBlock') }}
        </Button>
      </div>

      <div class="relative flex-1 min-h-0">
        <TimetableCalendar
          :occurrences="occurrences"
          :selected-date="selectedDate"
          :view="calendarView"
          @slot-select="openCreateDialog"
          @event-click="occ => { selectedOccurrence = occ }"
          @event-move="payload => moveOrResizeEvent({ ...payload, kind: 'move' })"
          @event-resize="payload => moveOrResizeEvent({ ...payload, kind: 'resize' })"
        />
      </div>

      <p
        v-if="unscheduledClasses.length > 0"
        class="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Icon name="i-lucide-info" class="size-3.5 shrink-0" />
        <span>{{ t('timetable.unscheduledHint', { count: unscheduledClasses.length }) }}</span>
      </p>
    </template>

    <TimetablePopover
      :occurrence="selectedOccurrence"
      @close="selectedOccurrence = null"
      @edit-custom="handleEditCustom"
      @delete-custom="handleRequestDelete"
      @edit-class="handleEditClass"
    />

    <TimetableEventDialog
      :open="showEventDialog"
      :event-item="editingEvent"
      :initial-date="draftDate"
      :initial-start-time="draftStartTime"
      :initial-end-time="draftEndTime"
      :saving="savingEvent"
      @update:open="val => { showEventDialog = val; if (!val) editingEvent = null }"
      @submit="handleSaveEvent"
    />

    <ClassesClassFormDialog
      :open="showClassDialog"
      :class-item="editingClass"
      :saving="savingClass"
      @update:open="handleClassDialogOpenChange"
      @submit="handleSaveClass"
    />

    <AlertDialog :open="Boolean(deletingOccurrence)" @update:open="val => { if (!val && !deletingEvent) deletingOccurrence = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t('timetable.deleteConfirmTitle') }}</AlertDialogTitle>
          <AlertDialogDescription>
            {{ t('timetable.deleteConfirmDesc', { title: deletingOccurrence?.title || '' }) }}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="deletingEvent">
            {{ t('common.cancel') }}
          </AlertDialogCancel>
          <AlertDialogAction
            class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            :disabled="deletingEvent"
            @click="confirmDeleteCustom"
          >
            {{ deletingEvent ? t('common.saving') : t('common.delete') }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
