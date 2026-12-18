import type { CreateTimetableEventInput, UpdateTimetableEventInput, UpsertClassOverrideInput } from '#shared/schemas/timetable'
import type {
  AdminSummaryDTO,
  AnnouncementDTO,
  ClassDTO,
  ClassOverridesResponseDTO,
  ClassSessionOverrideDTO,
  TimetableColor,
  TimetableEventDTO,
  TimetableListResponseDTO,
  TimetableOccurrence,
} from '#shared/types/domain'
import {
  addDaysToIsoDate,
  expandAnnouncementOccurrencesForDates,
  expandClassOccurrencesForDates,
  expandCustomOccurrencesForDates,
  getMondayOfWeek,
  getWeekDates,
  markOverlappingOccurrences,
  parseLocalIsoDate,
  shiftRepeatDays,
  toLocalIsoDate,
} from '#shared/utils/timetable'
import { toast } from 'vue-sonner'

export type TimetableViewMode = 'week' | 'day'

interface UndoMoveSnapshot {
  snapshotId: string
  id: string
  title: string
  previous: {
    start_time: string
    end_time: string
    event_date: string | null
    repeat_days: number[] | null
  }
}

export function useTimetable() {
  const { t } = useLocale()
  const route = useRoute()
  const router = useRouter()

  const todayIso = toLocalIsoDate(new Date())

  const initialDate = typeof route.query.date === 'string' && parseLocalIsoDate(route.query.date)
    ? route.query.date
    : todayIso

  const initialView: TimetableViewMode = route.query.view === 'day' || route.query.view === 'week'
    ? route.query.view
    : 'week'

  const selectedDate = ref<string>(initialDate)
  const calendarView = ref<TimetableViewMode>(initialView)
  const hasExplicitViewInUrl = ref(route.query.view === 'day' || route.query.view === 'week')
  const savingEvent = ref(false)
  const deletingEvent = ref(false)
  const savingClass = ref(false)
  const savingOverride = ref(false)
  const undoStack = ref<UndoMoveSnapshot[]>([])

  onMounted(() => {
    if (!hasExplicitViewInUrl.value && window.innerWidth < 768) {
      calendarView.value = 'day'
    }
  })

  watch([selectedDate, calendarView], ([dateVal, viewVal]) => {
    if (!import.meta.client)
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
  }, { immediate: true })

  watch(() => [route.query.date, route.query.view], ([qDate, qView]) => {
    if (typeof qDate === 'string' && parseLocalIsoDate(qDate) && qDate !== selectedDate.value) {
      selectedDate.value = qDate
    }
    if ((qView === 'week' || qView === 'day') && qView !== calendarView.value) {
      calendarView.value = qView
      hasExplicitViewInUrl.value = true
    }
  })

  const { data: timetableRes, pending: pendingEvents, error: eventsError, refresh: refreshEvents } = useInstantFetch<TimetableListResponseDTO>('/api/timetable', {
    key: 'admin-timetable',
  })
  const { data: overridesRes, refresh: refreshOverrides } = useInstantFetch<ClassOverridesResponseDTO>('/api/timetable/overrides', {
    key: 'admin-timetable-overrides',
  })
  const { data: announcements, refresh: refreshAnnouncements } = useInstantFetch<AnnouncementDTO[]>('/api/announcements', {
    key: 'admin-announcements',
  })
  const { data: classes, pending: pendingClasses, error: classesError, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
    key: 'admin-classes',
  })
  const { data: summary, refresh: refreshSummary } = useInstantFetch<AdminSummaryDTO>('/api/admin/summary', {
    key: 'admin-summary',
  })

  useLiveTopics(['timetable'], () => {
    void refreshEvents()
  })

  useLiveTopics(['classes', 'payments', 'students', 'announcements'], () => {
    void refreshClasses()
    void refreshOverrides()
    void refreshAnnouncements()
    void refreshSummary()
  })

  const customEvents = computed<TimetableEventDTO[]>(() => timetableRes.value?.items ?? [])
  const overrides = computed<ClassSessionOverrideDTO[]>(() => overridesRes.value?.items ?? [])
  const pendingMakeups = computed<ClassSessionOverrideDTO[]>(() => {
    const activeIds = new Set((classes.value ?? []).filter(c => c.active).map(c => c.id))
    return overrides.value
      .filter(ov => ov.status === 'cancelled' && activeIds.has(ov.class_id))
      .sort((a, b) => b.original_date.localeCompare(a.original_date))
  })
  const migrationMissing = computed(() => Boolean(timetableRes.value?.migrationMissing))
  const overridesMigrationMissing = computed(() => Boolean(overridesRes.value?.migrationMissing))
  const pending = computed(() => pendingEvents.value || pendingClasses.value)
  const loadError = computed(() => eventsError.value || classesError.value || null)

  const weekStartIso = computed(() => getMondayOfWeek(selectedDate.value))
  const visibleDates = computed<string[]>(() =>
    calendarView.value === 'week'
      ? getWeekDates(weekStartIso.value)
      : [selectedDate.value],
  )

  const unpaidByClassId = computed(() => {
    const map = new Map<string, number>()
    for (const row of summary.value?.classPerformance ?? []) {
      map.set(row.classId, row.unpaidCount)
    }
    return map
  })

  const expandedClasses = computed(() =>
    expandClassOccurrencesForDates(classes.value ?? [], visibleDates.value, unpaidByClassId.value, overrides.value),
  )

  const unscheduledClasses = computed(() => expandedClasses.value.unscheduledClasses)

  const occurrences = computed<TimetableOccurrence[]>(() => {
    const classOccs = expandedClasses.value.occurrences
    const customOccs = expandCustomOccurrencesForDates(customEvents.value, visibleDates.value)
    const annOccs = expandAnnouncementOccurrencesForDates(announcements.value ?? [], visibleDates.value, {
      includeDrafts: false,
    })
    return markOverlappingOccurrences([...classOccs, ...customOccs, ...annOccs])
  })

  const hasAnyItems = computed(() =>
    (classes.value ?? []).some(c => c.active)
    || customEvents.value.length > 0
    || overrides.value.length > 0
    || (announcements.value ?? []).some(a => Boolean(a.published && a.event_date && a.start_time && a.end_time)),
  )

  function goPrev() {
    const step = calendarView.value === 'week' ? -7 : -1
    selectedDate.value = addDaysToIsoDate(selectedDate.value, step)
  }

  function goNext() {
    const step = calendarView.value === 'week' ? 7 : 1
    selectedDate.value = addDaysToIsoDate(selectedDate.value, step)
  }

  function goToday() {
    selectedDate.value = toLocalIsoDate(new Date())
  }

  function setDate(iso: string) {
    if (parseLocalIsoDate(iso))
      selectedDate.value = iso
  }

  function setView(mode: TimetableViewMode) {
    hasExplicitViewInUrl.value = true
    calendarView.value = mode
  }

  async function refreshAll() {
    await Promise.all([refreshEvents(), refreshOverrides(), refreshAnnouncements(), refreshClasses(), refreshSummary()])
  }

  function replaceLocalEvents(nextItems: TimetableEventDTO[]) {
    timetableRes.value = {
      items: nextItems,
      migrationMissing: false,
    }
    invalidateFetchCache('admin-timetable')
  }

  async function createEvent(payload: CreateTimetableEventInput): Promise<TimetableEventDTO | null> {
    markLocalMutation(['timetable'])
    savingEvent.value = true
    try {
      const created = await $fetch<TimetableEventDTO>('/api/timetable', {
        method: 'POST',
        body: payload,
      })
      replaceLocalEvents([...customEvents.value, created])
      notifyLiveChange(['timetable'])
      toast.success(t('timetable.createdToast'))
      return created
    }
    catch (err: any) {
      toast.error(err?.data?.message || 'Failed to add time block')
      return null
    }
    finally {
      savingEvent.value = false
    }
  }

  async function updateEvent(id: string, payload: UpdateTimetableEventInput): Promise<TimetableEventDTO | null> {
    markLocalMutation(['timetable'])
    savingEvent.value = true
    try {
      const updated = await $fetch<TimetableEventDTO>(`/api/timetable/${id}`, {
        method: 'PATCH',
        body: payload,
      })
      replaceLocalEvents(customEvents.value.map(item => (item.id === updated.id ? updated : item)))
      notifyLiveChange(['timetable'])
      toast.success(t('timetable.updatedToast'))
      return updated
    }
    catch (err: any) {
      toast.error(err?.data?.message || 'Failed to update time block')
      return null
    }
    finally {
      savingEvent.value = false
    }
  }

  async function deleteEvent(id: string): Promise<boolean> {
    markLocalMutation(['timetable'])
    deletingEvent.value = true
    try {
      await $fetch(`/api/timetable/${id}`, { method: 'DELETE' })
      replaceLocalEvents(customEvents.value.filter(item => item.id !== id))
      undoStack.value = undoStack.value.filter(snap => snap.id !== id)
      notifyLiveChange(['timetable'])
      toast.success(t('timetable.deletedToast'))
      return true
    }
    catch (err: any) {
      toast.error(err?.data?.message || 'Failed to delete time block')
      return false
    }
    finally {
      deletingEvent.value = false
    }
  }

  async function undoLastMoveOrResize(snapshotId?: string) {
    const idx = snapshotId
      ? undoStack.value.findIndex(item => item.snapshotId === snapshotId)
      : undoStack.value.length - 1
    if (idx < 0)
      return

    const snap = undoStack.value[idx]
    if (!snap)
      return
    undoStack.value.splice(idx, 1)

    const currentList = customEvents.value
    const prevTarget = currentList.find(item => item.id === snap.id)
    if (!prevTarget)
      return

    const optimistic: TimetableEventDTO = {
      ...prevTarget,
      start_time: snap.previous.start_time,
      end_time: snap.previous.end_time,
      event_date: snap.previous.event_date,
      repeat_days: snap.previous.repeat_days,
    }
    markLocalMutation(['timetable'])
    replaceLocalEvents(currentList.map(item => (item.id === snap.id ? optimistic : item)))

    try {
      const restored = await $fetch<TimetableEventDTO>(`/api/timetable/${snap.id}`, {
        method: 'PATCH',
        body: snap.previous,
      })
      replaceLocalEvents(customEvents.value.map(item => (item.id === restored.id ? restored : item)))
      notifyLiveChange(['timetable'])
      toast.success(t('timetable.restoredToast'))
    }
    catch (err: any) {
      replaceLocalEvents(currentList)
      toast.error(err?.data?.message || 'Failed to undo change')
    }
  }

  async function moveOrResizeEvent(params: {
    occurrence: TimetableOccurrence
    newDate: string
    newStartTime: string
    newEndTime: string
    kind: 'move' | 'resize'
    revert: () => void
  }) {
    const { occurrence, newDate, newStartTime, newEndTime, kind, revert } = params
    if (occurrence.locked || occurrence.kind !== 'custom' || !occurrence.customEvent) {
      revert()
      return
    }

    const existing = occurrence.customEvent
    const snapshot: UndoMoveSnapshot = {
      snapshotId: `${existing.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      id: existing.id,
      title: existing.title,
      previous: {
        start_time: existing.start_time,
        end_time: existing.end_time,
        event_date: existing.event_date,
        repeat_days: existing.repeat_days ? [...existing.repeat_days] : null,
      },
    }

    let nextEventDate = existing.event_date
    let nextRepeatDays = existing.repeat_days ? [...existing.repeat_days] : null

    if (existing.event_date) {
      nextEventDate = newDate
      nextRepeatDays = null
    }
    else if (existing.repeat_days && existing.repeat_days.length > 0) {
      const oldDt = parseLocalIsoDate(occurrence.date)
      const newDt = parseLocalIsoDate(newDate)
      const deltaDays = oldDt && newDt
        ? Math.round((newDt.getTime() - oldDt.getTime()) / (24 * 60 * 60 * 1000))
        : 0
      // TODO: support "only this one" override for weekly repeating blocks in a future version
      nextRepeatDays = deltaDays !== 0 ? shiftRepeatDays(existing.repeat_days, deltaDays) : existing.repeat_days
      nextEventDate = null
    }

    const patchBody: UpdateTimetableEventInput = {
      start_time: newStartTime,
      end_time: newEndTime,
      event_date: nextEventDate,
      repeat_days: nextRepeatDays,
    }

    const prevList = customEvents.value
    const optimistic: TimetableEventDTO = {
      ...existing,
      start_time: newStartTime,
      end_time: newEndTime,
      event_date: nextEventDate,
      repeat_days: nextRepeatDays,
    }
    markLocalMutation(['timetable'])
    replaceLocalEvents(prevList.map(item => (item.id === existing.id ? optimistic : item)))

    try {
      const updated = await $fetch<TimetableEventDTO>(`/api/timetable/${existing.id}`, {
        method: 'PATCH',
        body: patchBody,
      })
      replaceLocalEvents(customEvents.value.map(item => (item.id === updated.id ? updated : item)))
      notifyLiveChange(['timetable'])
      undoStack.value.push(snapshot)
      toast.success(t(kind === 'move' ? 'timetable.movedToast' : 'timetable.resizedToast'), {
        action: {
          label: t('timetable.undo'),
          onClick: () => {
            void undoLastMoveOrResize(snapshot.snapshotId)
          },
        },
      })
    }
    catch (err: any) {
      replaceLocalEvents(prevList)
      revert()
      toast.error(err?.data?.message || 'Unable to save time change')
    }
  }

  async function saveEditedClass(
    classId: string,
    payload: {
      subject: string
      grade: string
      group_name: string | null
      teacher_name: string
      schedule_time: string
      price: number
      currency: string
      description: string | null
      active: boolean
    },
  ): Promise<boolean> {
    markLocalMutation(['classes'])
    savingClass.value = true
    try {
      const updated = await $fetch<ClassDTO>(`/api/classes/${classId}`, {
        method: 'PATCH',
        body: payload,
      })
      if (classes.value) {
        classes.value = classes.value.map(c => (c.id === updated.id ? updated : c))
      }
      invalidateFetchCache('admin-classes')
      invalidateFetchCache('student-classes')
      invalidateFetchCache('student-class-catalog')
      invalidateFetchCache('admin-students')
      invalidateFetchCache('payments-')
      invalidateFetchCache('admin-reports-')
      invalidateFetchCache('admin-summary')
      notifyLiveChange(['classes', 'students', 'payments'])
      void refreshSummary()
      toast.success(`Updated "${payload.subject}"`)
      return true
    }
    catch (err: any) {
      toast.error(err?.data?.message || 'Failed to update class')
      return false
    }
    finally {
      savingClass.value = false
    }
  }

  async function saveClassOverride(payload: UpsertClassOverrideInput): Promise<ClassSessionOverrideDTO | null> {
    markLocalMutation(['classes', 'announcements'])
    savingOverride.value = true
    try {
      const saved = await $fetch<ClassSessionOverrideDTO>('/api/timetable/overrides', {
        method: 'POST',
        body: payload,
      })
      const existingList = overrides.value.filter(o => o.id !== saved.id && !(o.class_id === saved.class_id && o.original_date === saved.original_date))
      overridesRes.value = {
        items: [saved, ...existingList],
        migrationMissing: false,
      }
      invalidateFetchCache('admin-timetable-overrides')
      invalidateFetchCache('student-timetable-overrides')
      invalidateFetchCache('admin-announcements')
      invalidateFetchCache('student-announcements')
      invalidateFetchCache('admin-summary')
      notifyLiveChange(['classes', 'announcements'])
      void refreshAnnouncements()
      toast.success(t('timetable.overrideSavedToast'))
      return saved
    }
    catch (err: any) {
      toast.error(err?.data?.message || 'Failed to update class schedule for this day')
      return null
    }
    finally {
      savingOverride.value = false
    }
  }

  async function restoreClassOverride(id: string): Promise<boolean> {
    markLocalMutation(['classes'])
    savingOverride.value = true
    try {
      await $fetch(`/api/timetable/overrides/${id}`, { method: 'DELETE' })
      overridesRes.value = {
        items: overrides.value.filter(o => o.id !== id),
        migrationMissing: false,
      }
      invalidateFetchCache('admin-timetable-overrides')
      invalidateFetchCache('student-timetable-overrides')
      notifyLiveChange(['classes'])
      toast.success(t('timetable.overrideRestoredToast'))
      return true
    }
    catch (err: any) {
      toast.error(err?.data?.message || 'Failed to restore original class')
      return false
    }
    finally {
      savingOverride.value = false
    }
  }

  return {
    selectedDate,
    calendarView,
    weekStartIso,
    visibleDates,
    occurrences,
    unscheduledClasses,
    customEvents,
    overrides,
    pendingMakeups,
    announcements,
    classes,
    hasAnyItems,
    pending,
    loadError,
    migrationMissing,
    overridesMigrationMissing,
    savingEvent,
    deletingEvent,
    savingClass,
    savingOverride,
    goPrev,
    goNext,
    goToday,
    setDate,
    setView,
    refreshAll,
    refreshAnnouncements,
    createEvent,
    updateEvent,
    deleteEvent,
    moveOrResizeEvent,
    undoLastMoveOrResize,
    saveEditedClass,
    saveClassOverride,
    restoreClassOverride,
  }
}

export const TIMETABLE_COLOR_OPTIONS: ReadonlyArray<{ value: TimetableColor, swatchClass: string }> = [
  { value: 'blue', swatchClass: 'bg-blue-500' },
  { value: 'emerald', swatchClass: 'bg-emerald-500' },
  { value: 'amber', swatchClass: 'bg-amber-500' },
  { value: 'rose', swatchClass: 'bg-rose-500' },
  { value: 'violet', swatchClass: 'bg-violet-500' },
  { value: 'slate', swatchClass: 'bg-slate-500' },
]
