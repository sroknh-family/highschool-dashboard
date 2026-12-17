import type { CreateTimetableEventInput, UpdateTimetableEventInput } from '#shared/schemas/timetable'
import type {
  AdminSummaryDTO,
  ClassDTO,
  TimetableColor,
  TimetableEventDTO,
  TimetableListResponseDTO,
  TimetableOccurrence,
} from '#shared/types/domain'
import {
  addDaysToIsoDate,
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
  const { data: classes, pending: pendingClasses, error: classesError, refresh: refreshClasses } = useInstantFetch<ClassDTO[]>('/api/classes', {
    key: 'admin-classes',
  })
  const { data: summary, refresh: refreshSummary } = useInstantFetch<AdminSummaryDTO>('/api/admin/summary', {
    key: 'admin-summary',
  })

  useLiveTopics(['classes', 'payments', 'students'], () => {
    void refreshClasses()
    void refreshSummary()
  })

  const customEvents = computed<TimetableEventDTO[]>(() => timetableRes.value?.items ?? [])
  const migrationMissing = computed(() => Boolean(timetableRes.value?.migrationMissing))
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
    expandClassOccurrencesForDates(classes.value ?? [], visibleDates.value, unpaidByClassId.value),
  )

  const unscheduledClasses = computed(() => expandedClasses.value.unscheduledClasses)

  const occurrences = computed<TimetableOccurrence[]>(() => {
    const classOccs = expandedClasses.value.occurrences
    const customOccs = expandCustomOccurrencesForDates(customEvents.value, visibleDates.value)
    return markOverlappingOccurrences([...classOccs, ...customOccs])
  })

  const hasAnyItems = computed(() =>
    (classes.value ?? []).some(c => c.active) || customEvents.value.length > 0,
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
    await Promise.all([refreshEvents(), refreshClasses(), refreshSummary()])
  }

  function replaceLocalEvents(nextItems: TimetableEventDTO[]) {
    timetableRes.value = {
      items: nextItems,
      migrationMissing: false,
    }
    invalidateFetchCache('admin-timetable')
  }

  async function createEvent(payload: CreateTimetableEventInput): Promise<TimetableEventDTO | null> {
    savingEvent.value = true
    try {
      const created = await $fetch<TimetableEventDTO>('/api/timetable', {
        method: 'POST',
        body: payload,
      })
      replaceLocalEvents([...customEvents.value, created])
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
    savingEvent.value = true
    try {
      const updated = await $fetch<TimetableEventDTO>(`/api/timetable/${id}`, {
        method: 'PATCH',
        body: payload,
      })
      replaceLocalEvents(customEvents.value.map(item => (item.id === updated.id ? updated : item)))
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
    deletingEvent.value = true
    try {
      await $fetch(`/api/timetable/${id}`, { method: 'DELETE' })
      replaceLocalEvents(customEvents.value.filter(item => item.id !== id))
      undoStack.value = undoStack.value.filter(snap => snap.id !== id)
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

  async function undoLastMoveOrResize() {
    const snap = undoStack.value.pop()
    if (!snap)
      return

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
    replaceLocalEvents(currentList.map(item => (item.id === snap.id ? optimistic : item)))

    try {
      const restored = await $fetch<TimetableEventDTO>(`/api/timetable/${snap.id}`, {
        method: 'PATCH',
        body: snap.previous,
      })
      replaceLocalEvents(customEvents.value.map(item => (item.id === restored.id ? restored : item)))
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
    replaceLocalEvents(prevList.map(item => (item.id === existing.id ? optimistic : item)))

    try {
      const updated = await $fetch<TimetableEventDTO>(`/api/timetable/${existing.id}`, {
        method: 'PATCH',
        body: patchBody,
      })
      replaceLocalEvents(customEvents.value.map(item => (item.id === updated.id ? updated : item)))
      undoStack.value.push(snapshot)
      toast.success(t(kind === 'move' ? 'timetable.movedToast' : 'timetable.resizedToast'), {
        action: {
          label: t('timetable.undo'),
          onClick: () => {
            void undoLastMoveOrResize()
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

  return {
    selectedDate,
    calendarView,
    weekStartIso,
    visibleDates,
    occurrences,
    unscheduledClasses,
    customEvents,
    classes,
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
    setDate,
    setView,
    refreshAll,
    createEvent,
    updateEvent,
    deleteEvent,
    moveOrResizeEvent,
    undoLastMoveOrResize,
    saveEditedClass,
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
