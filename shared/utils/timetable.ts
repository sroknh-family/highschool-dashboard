import type {
  AnnouncementDTO,
  ClassDTO,
  ClassSessionOverrideDTO,
  TimetableColor,
  TimetableEventDTO,
  TimetableOccurrence,
} from '#shared/types/domain'
import { formatClassDisplayName, normalizeClassSubject } from '#shared/constants/content'
import { CLASS_DAY_TO_JS_DOW, tryParseClassSchedule } from './classSchedule'

export function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseLocalIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim())
  if (!match)
    return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (!y || !m || !d)
    return null
  const dt = new Date(y, m - 1, d, 0, 0, 0, 0)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d)
    return null
  return dt
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const dt = parseLocalIsoDate(isoDate)
  if (!dt)
    return isoDate
  dt.setDate(dt.getDate() + days)
  return toLocalIsoDate(dt)
}

export function getMondayOfWeek(isoDate: string): string {
  const dt = parseLocalIsoDate(isoDate) ?? new Date()
  const dow = dt.getDay() // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow
  dt.setDate(dt.getDate() + diffToMonday)
  return toLocalIsoDate(dt)
}

export function getWeekDates(mondayIso: string): string[] {
  const normalizedMonday = getMondayOfWeek(mondayIso)
  return Array.from({ length: 7 }, (_, i) => addDaysToIsoDate(normalizedMonday, i))
}

export function timeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || '').trim())
  if (!match)
    return 0
  return (Number(match[1]) || 0) * 60 + (Number(match[2]) || 0)
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)))
  const h = Math.floor(clamped / 60)
  const m = clamped % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function snapMinutesTo15(totalMinutes: number): number {
  return Math.round(totalMinutes / 15) * 15
}

// TODO: support "only this one" exception override for weekly repeating blocks in a future version
export function shiftRepeatDays(repeatDays: number[], deltaDays: number): number[] {
  const shifted = repeatDays.map(d => (((d + deltaDays) % 7) + 7) % 7)
  return [...new Set(shifted)].sort((a, b) => a - b)
}

export function getSubjectColorKey(subject: string): TimetableColor {
  const normalized = normalizeClassSubject(subject)
  if (normalized === 'Chemistry')
    return 'emerald'
  if (normalized === 'Mathematic')
    return 'blue'
  return 'violet'
}

export function expandClassOccurrencesForDates(
  classes: ReadonlyArray<ClassDTO>,
  dates: ReadonlyArray<string>,
  unpaidByClassId?: ReadonlyMap<string, number>,
  overrides?: ReadonlyArray<ClassSessionOverrideDTO>,
): { occurrences: TimetableOccurrence[], unscheduledClasses: ClassDTO[] } {
  const occurrences: TimetableOccurrence[] = []
  const unscheduledClasses: ClassDTO[] = []

  const parsedDates = dates
    .map(date => ({ date, dow: parseLocalIsoDate(date)?.getDay() ?? -1 }))
    .filter(item => item.dow >= 0)
  const visibleDateSet = new Set(parsedDates.map(item => item.date))

  const overrideByKey = new Map<string, ClassSessionOverrideDTO>()
  const activeClassMap = new Map<string, ClassDTO>()
  for (const ov of overrides ?? []) {
    overrideByKey.set(`${ov.class_id}:${ov.original_date}`, ov)
  }

  for (const cls of classes) {
    if (!cls.active)
      continue

    activeClassMap.set(cls.id, cls)

    const parsed = tryParseClassSchedule(cls.schedule_time)
    if (!parsed) {
      unscheduledClasses.push(cls)
      continue
    }

    const dowSet = new Set(parsed.days.map(day => CLASS_DAY_TO_JS_DOW[day]))
    const color = getSubjectColorKey(cls.subject)
    const displayName = formatClassDisplayName(cls)
    const unpaidCount = unpaidByClassId?.get(cls.id) ?? 0

    for (const { date, dow } of parsedDates) {
      if (!dowSet.has(dow))
        continue

      const ov = overrideByKey.get(`${cls.id}:${date}`) ?? null

      occurrences.push({
        id: `class:${cls.id}:${date}`,
        kind: 'class',
        sourceId: cls.id,
        title: displayName,
        subtitle: cls.teacher_name,
        note: ov?.reason ?? cls.description ?? null,
        color,
        date,
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        locked: true,
        hasConflict: false,
        isRecurring: true,
        repeatDays: [...dowSet].sort((a, b) => a - b),
        grade: cls.grade,
        subject: normalizeClassSubject(cls.subject),
        unpaidCount,
        studentCount: cls.studentCount,
        teacherName: cls.teacher_name,
        scheduleText: cls.schedule_time,
        cancelled: Boolean(ov),
        overrideStatus: ov?.status ?? null,
        override: ov,
        classItem: cls,
      })
    }
  }

  for (const ov of overrides ?? []) {
    if (ov.status !== 'rescheduled' || !ov.makeup_date || !ov.makeup_start_time || !ov.makeup_end_time)
      continue
    if (!visibleDateSet.has(ov.makeup_date))
      continue

    const cls = activeClassMap.get(ov.class_id)
    if (!cls)
      continue

    const color = getSubjectColorKey(cls.subject)
    const displayName = formatClassDisplayName(cls)
    const unpaidCount = unpaidByClassId?.get(cls.id) ?? 0

    occurrences.push({
      id: `makeup:${ov.id}:${ov.makeup_date}`,
      kind: 'makeup',
      sourceId: ov.id,
      title: displayName,
      subtitle: cls.teacher_name,
      note: ov.reason ?? null,
      color,
      date: ov.makeup_date,
      startTime: ov.makeup_start_time.slice(0, 5),
      endTime: ov.makeup_end_time.slice(0, 5),
      locked: true,
      hasConflict: false,
      isRecurring: false,
      repeatDays: null,
      grade: cls.grade,
      subject: normalizeClassSubject(cls.subject),
      unpaidCount,
      studentCount: cls.studentCount,
      teacherName: cls.teacher_name,
      scheduleText: cls.schedule_time,
      overrideStatus: 'rescheduled',
      override: ov,
      originalDate: ov.original_date,
      classItem: cls,
    })
  }

  return { occurrences, unscheduledClasses }
}

export function expandAnnouncementOccurrencesForDates(
  announcements: ReadonlyArray<AnnouncementDTO>,
  dates: ReadonlyArray<string>,
  opts: { includeDrafts?: boolean } = {},
): TimetableOccurrence[] {
  const dateSet = new Set(dates)
  const occurrences: TimetableOccurrence[] = []

  for (const ann of announcements) {
    if (!opts.includeDrafts && !ann.published)
      continue
    if (!ann.event_date || !ann.start_time || !ann.end_time)
      continue
    if (!dateSet.has(ann.event_date))
      continue

    const targetNames = ann.targetClasses?.length
      ? ann.targetClasses.map(cls => formatClassDisplayName(cls))
      : ann.classInfo
        ? [formatClassDisplayName(ann.classInfo)]
        : []
    const hasTargetedClasses = Boolean(ann.target_class_ids?.length || ann.class_id)
    const audienceLabel = targetNames.length
      ? targetNames.join(', ')
      : (hasTargetedClasses ? 'Selected class' : null)
    occurrences.push({
      id: `announcement:${ann.id}:${ann.event_date}`,
      kind: 'announcement',
      sourceId: ann.id,
      title: ann.title,
      subtitle: audienceLabel,
      note: ann.body,
      color: hasTargetedClasses ? 'violet' : 'amber',
      date: ann.event_date,
      startTime: ann.start_time.slice(0, 5),
      endTime: ann.end_time.slice(0, 5),
      locked: true,
      hasConflict: false,
      isRecurring: false,
      repeatDays: null,
      grade: ann.classInfo?.grade ?? ann.targetClasses?.[0]?.grade ?? null,
      subject: ann.classInfo?.subject ?? ann.targetClasses?.[0]?.subject ?? null,
      audienceLabel,
      announcement: ann,
    })
  }

  return occurrences
}

export function expandCustomOccurrencesForDates(
  events: ReadonlyArray<TimetableEventDTO>,
  dates: ReadonlyArray<string>,
): TimetableOccurrence[] {
  const occurrences: TimetableOccurrence[] = []

  const parsedDates = dates
    .map(date => ({ date, dow: parseLocalIsoDate(date)?.getDay() ?? -1 }))
    .filter(item => item.dow >= 0)

  for (const ev of events) {
    const startTime = ev.start_time.slice(0, 5)
    const endTime = ev.end_time.slice(0, 5)

    if (ev.event_date) {
      if (dates.includes(ev.event_date)) {
        occurrences.push({
          id: `custom:${ev.id}:${ev.event_date}`,
          kind: 'custom',
          sourceId: ev.id,
          title: ev.title,
          subtitle: ev.note,
          note: ev.note,
          color: ev.color,
          date: ev.event_date,
          startTime,
          endTime,
          locked: false,
          hasConflict: false,
          isRecurring: false,
          repeatDays: null,
          customEvent: ev,
        })
      }
      continue
    }

    if (Array.isArray(ev.repeat_days) && ev.repeat_days.length > 0) {
      const dowSet = new Set(ev.repeat_days)
      for (const { date, dow } of parsedDates) {
        if (!dowSet.has(dow))
          continue
        occurrences.push({
          id: `custom:${ev.id}:${date}`,
          kind: 'custom',
          sourceId: ev.id,
          title: ev.title,
          subtitle: ev.note,
          note: ev.note,
          color: ev.color,
          date,
          startTime,
          endTime,
          locked: false,
          hasConflict: false,
          isRecurring: true,
          repeatDays: ev.repeat_days,
          customEvent: ev,
        })
      }
    }
  }

  return occurrences
}

export function markOverlappingOccurrences(
  items: ReadonlyArray<TimetableOccurrence>,
): TimetableOccurrence[] {
  const result = items.map(item => ({ ...item, hasConflict: false }))
  const byDate = new Map<string, number[]>()

  result.forEach((item, index) => {
    if (item.cancelled)
      return
    const list = byDate.get(item.date) ?? []
    list.push(index)
    byDate.set(item.date, list)
  })

  for (const indices of byDate.values()) {
    if (indices.length < 2)
      continue

    const sorted = [...indices].sort(
      (a, b) => timeToMinutes(result[a]!.startTime) - timeToMinutes(result[b]!.startTime),
    )

    for (let i = 0; i < sorted.length; i++) {
      const idxA = sorted[i]!
      const startA = timeToMinutes(result[idxA]!.startTime)
      const endA = timeToMinutes(result[idxA]!.endTime)

      for (let j = i + 1; j < sorted.length; j++) {
        const idxB = sorted[j]!
        const startB = timeToMinutes(result[idxB]!.startTime)
        if (startB >= endA)
          break
        const endB = timeToMinutes(result[idxB]!.endTime)
        if (startA < endB && startB < endA) {
          result[idxA]!.hasConflict = true
          result[idxB]!.hasConflict = true
        }
      }
    }
  }

  return result
}
