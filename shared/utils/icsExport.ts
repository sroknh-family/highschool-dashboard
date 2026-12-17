import type {
  AnnouncementDTO,
  ClassDTO,
  ClassSessionOverrideDTO,
  TimetableEventDTO,
  TimetableOccurrence,
} from '#shared/types/domain'
import { formatClassDisplayName } from '#shared/constants/content'
import {
  CLASS_DAY_TO_JS_DOW,
  tryParseClassSchedule,
} from '#shared/utils/classSchedule'
import {
  addDaysToIsoDate,
  getMondayOfWeek,
  parseLocalIsoDate,
  toLocalIsoDate,
} from '#shared/utils/timetable'

const JS_DOW_TO_ICS_DAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const
const MONDAY_FIRST_ORDER = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const
const ICS_PRODID = '-//Sroknh Family//Timetable//EN'
const CRLF = '\r\n'

export interface FullScheduleIcsInput {
  classes: ReadonlyArray<
    Pick<ClassDTO, 'id' | 'subject' | 'grade' | 'group_name' | 'teacher_name' | 'schedule_time' | 'active'>
  >
  overrides?: ReadonlyArray<ClassSessionOverrideDTO>
  announcements?: ReadonlyArray<AnnouncementDTO>
  customEvents?: ReadonlyArray<TimetableEventDTO>
  calendarName?: string
  referenceDate?: string
}

export interface FullScheduleIcsResult {
  content: string
  eventCount: number
}

export function jsDowToIcsByDay(dow: number): string {
  return JS_DOW_TO_ICS_DAY[((dow % 7) + 7) % 7] ?? 'MO'
}

export function sortIcsByDays(days: ReadonlyArray<string>): string[] {
  const unique = new Set(days)
  return MONDAY_FIRST_ORDER.filter(day => unique.has(day))
}

export function escapeIcsText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replace(/\r?\n/g, '\\n')
}

export function formatIcsDateTime(isoDate: string, time: string): string {
  const datePart = isoDate.replaceAll('-', '')
  const [hh = '00', mm = '00', ss = '00'] = time.split(':')
  return `${datePart}T${hh.padStart(2, '0')}${mm.padStart(2, '0')}${ss.slice(0, 2).padStart(2, '0')}`
}

export function formatIcsUtcStamp(now = new Date()): string {
  const year = now.getUTCFullYear()
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')
  const day = String(now.getUTCDate()).padStart(2, '0')
  const hours = String(now.getUTCHours()).padStart(2, '0')
  const minutes = String(now.getUTCMinutes()).padStart(2, '0')
  const seconds = String(now.getUTCSeconds()).padStart(2, '0')
  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`
}

/**
 * Folds an iCalendar line at 75 UTF-8 octets without splitting multi-byte
 * characters (important for Khmer Unicode text).
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(line).length <= 75)
    return line

  const chunks: string[] = []
  let current = ''
  let currentBytes = 0
  let maxBytes = 75

  for (const char of line) {
    const charBytes = encoder.encode(char).length
    if (currentBytes + charBytes > maxBytes && current.length > 0) {
      chunks.push(current)
      current = ` ${char}`
      currentBytes = 1 + charBytes
      maxBytes = 74
    }
    else {
      current += char
      currentBytes += charBytes
    }
  }

  if (current)
    chunks.push(current)

  return chunks.join(CRLF)
}

function findFirstMatchingDateInWeek(weekMondayIso: string, targetDows: ReadonlySet<number>): string {
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = addDaysToIsoDate(weekMondayIso, offset)
    const parsed = parseLocalIsoDate(candidate)
    if (parsed && targetDows.has(parsed.getDay()))
      return candidate
  }
  return weekMondayIso
}

function buildOccurrenceDescription(occurrence: TimetableOccurrence): string {
  const parts: string[] = []
  if (occurrence.subtitle)
    parts.push(occurrence.subtitle)
  if (occurrence.audienceLabel && occurrence.audienceLabel !== occurrence.subtitle)
    parts.push(`Audience: ${occurrence.audienceLabel}`)
  if (occurrence.teacherName)
    parts.push(`Teacher: ${occurrence.teacherName}`)
  if (occurrence.scheduleText)
    parts.push(`Schedule: ${occurrence.scheduleText}`)
  if (occurrence.originalDate)
    parts.push(`Rescheduled from: ${occurrence.originalDate}`)
  if (occurrence.note)
    parts.push(occurrence.note)
  return parts.join('\n')
}

export function buildGoogleCalendarUrl(occurrence: TimetableOccurrence): string {
  const url = new URL('https://calendar.google.com/calendar/render')
  url.searchParams.set('action', 'TEMPLATE')

  const title = occurrence.kind === 'makeup'
    ? `Make-up: ${occurrence.title}`
    : occurrence.title
  url.searchParams.set('text', title)

  const start = formatIcsDateTime(occurrence.date, occurrence.startTime)
  const end = formatIcsDateTime(occurrence.date, occurrence.endTime)
  url.searchParams.set('dates', `${start}/${end}`)

  const details = buildOccurrenceDescription(occurrence)
  if (details)
    url.searchParams.set('details', details)

  if (occurrence.isRecurring && occurrence.repeatDays?.length) {
    const byDays = sortIcsByDays(occurrence.repeatDays.map(jsDowToIcsByDay))
    if (byDays.length)
      url.searchParams.set('recur', `RRULE:FREQ=WEEKLY;BYDAY=${byDays.join(',')}`)
  }

  return url.toString()
}

function wrapVCalendar(eventBlocks: string[], calendarName: string): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${ICS_PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    ...eventBlocks,
    'END:VCALENDAR',
  ]
  return `${lines.map(foldIcsLine).join(CRLF)}${CRLF}`
}

export function buildSingleOccurrenceIcs(
  occurrence: TimetableOccurrence,
  options: { calendarName?: string, now?: Date } = {},
): string {
  const calendarName = options.calendarName ?? 'Sroknh Family Schedule'
  if (occurrence.cancelled)
    return wrapVCalendar([], calendarName)

  const stamp = formatIcsUtcStamp(options.now)
  const summary = occurrence.kind === 'makeup'
    ? `Make-up: ${occurrence.title}`
    : occurrence.title
  const description = buildOccurrenceDescription(occurrence)

  const lines = [
    'BEGIN:VEVENT',
    `UID:${occurrence.sourceId}-${occurrence.date}@sroknh.timetable`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${formatIcsDateTime(occurrence.date, occurrence.startTime)}`,
    `DTEND:${formatIcsDateTime(occurrence.date, occurrence.endTime)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
  ]

  if (description)
    lines.push(`DESCRIPTION:${escapeIcsText(description)}`)

  if (occurrence.isRecurring && occurrence.repeatDays?.length) {
    const byDays = sortIcsByDays(occurrence.repeatDays.map(jsDowToIcsByDay))
    if (byDays.length)
      lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${byDays.join(',')}`)
  }

  lines.push('END:VEVENT')
  return wrapVCalendar(lines, calendarName)
}

export function buildFullScheduleIcs(
  input: FullScheduleIcsInput,
  now = new Date(),
): FullScheduleIcsResult {
  const calendarName = input.calendarName ?? 'Sroknh Family Schedule'
  const referenceDate = input.referenceDate ?? toLocalIsoDate(now)
  const weekMonday = getMondayOfWeek(referenceDate)
  const stamp = formatIcsUtcStamp(now)

  const overrides = input.overrides ?? []
  const overridesByClass = new Map<string, ClassSessionOverrideDTO[]>()
  for (const ov of overrides) {
    const list = overridesByClass.get(ov.class_id)
    if (list)
      list.push(ov)
    else
      overridesByClass.set(ov.class_id, [ov])
  }

  const activeClassById = new Map(
    input.classes.filter(cls => cls.active).map(cls => [cls.id, cls]),
  )
  const eventLines: string[] = []
  let eventCount = 0

  for (const cls of input.classes) {
    if (!cls.active)
      continue
    const parsed = tryParseClassSchedule(cls.schedule_time)
    if (!parsed)
      continue

    const targetDows = new Set(parsed.days.map(day => CLASS_DAY_TO_JS_DOW[day]))
    const firstDate = findFirstMatchingDateInWeek(weekMonday, targetDows)
    const byDays = sortIcsByDays([...targetDows].map(jsDowToIcsByDay))
    if (!byDays.length)
      continue

    const summary = formatClassDisplayName(cls)
    const gradeLabel = cls.grade?.trim()
      ? (/^grade\b/i.test(cls.grade.trim()) ? cls.grade.trim() : `Grade ${cls.grade.trim()}`)
      : null
    const descParts = [
      cls.subject,
      gradeLabel,
      cls.teacher_name ? `Teacher: ${cls.teacher_name}` : null,
      cls.schedule_time ? `Schedule: ${cls.schedule_time}` : null,
    ].filter(Boolean)

    eventLines.push(
      'BEGIN:VEVENT',
      `UID:class-${cls.id}@sroknh.timetable`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${formatIcsDateTime(firstDate, parsed.startTime)}`,
      `DTEND:${formatIcsDateTime(firstDate, parsed.endTime)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${byDays.join(',')}`,
      `SUMMARY:${escapeIcsText(summary)}`,
    )
    if (descParts.length)
      eventLines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`)

    const classOverrides = overridesByClass.get(cls.id) ?? []
    const seenDates = new Set<string>()
    for (const ov of classOverrides) {
      if (ov.original_date < firstDate)
        continue
      const parsedOvDate = parseLocalIsoDate(ov.original_date)
      if (!parsedOvDate || !targetDows.has(parsedOvDate.getDay()))
        continue
      if (seenDates.has(ov.original_date))
        continue
      seenDates.add(ov.original_date)
      eventLines.push(`EXDATE:${formatIcsDateTime(ov.original_date, parsed.startTime)}`)
    }

    eventLines.push('END:VEVENT')
    eventCount += 1
  }

  for (const ov of overrides) {
    if (ov.status !== 'rescheduled' || !ov.makeup_date || !ov.makeup_start_time || !ov.makeup_end_time)
      continue
    const cls = activeClassById.get(ov.class_id)
    if (!cls)
      continue
    const classTitle = formatClassDisplayName(cls)
    const descParts = [
      `Make-up session (moved from ${ov.original_date})`,
      ov.reason ? `Note: ${ov.reason}` : null,
    ].filter(Boolean)

    eventLines.push(
      'BEGIN:VEVENT',
      `UID:makeup-${ov.id}@sroknh.timetable`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${formatIcsDateTime(ov.makeup_date, ov.makeup_start_time)}`,
      `DTEND:${formatIcsDateTime(ov.makeup_date, ov.makeup_end_time)}`,
      `SUMMARY:${escapeIcsText(`Make-up: ${classTitle}`)}`,
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      'END:VEVENT',
    )
    eventCount += 1
  }

  for (const ann of input.announcements ?? []) {
    if (!ann.published || !ann.event_date || !ann.start_time || !ann.end_time)
      continue
    const hasTargetedClasses = Boolean(ann.target_class_ids?.length || ann.class_id)
    const audience = ann.targetClasses?.length
      ? ann.targetClasses.map(c => formatClassDisplayName(c)).join(', ')
      : ann.classInfo
        ? formatClassDisplayName(ann.classInfo)
        : (hasTargetedClasses ? 'Selected Class' : 'All Students')

    eventLines.push(
      'BEGIN:VEVENT',
      `UID:notice-${ann.id}@sroknh.timetable`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${formatIcsDateTime(ann.event_date, ann.start_time)}`,
      `DTEND:${formatIcsDateTime(ann.event_date, ann.end_time)}`,
      `SUMMARY:${escapeIcsText(`[Notice] ${ann.title}`)}`,
      `DESCRIPTION:${escapeIcsText(`For: ${audience}\n${ann.body}`)}`,
      'END:VEVENT',
    )
    eventCount += 1
  }

  for (const ev of input.customEvents ?? []) {
    if (ev.event_date) {
      eventLines.push(
        'BEGIN:VEVENT',
        `UID:private-${ev.id}@sroknh.timetable`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${formatIcsDateTime(ev.event_date, ev.start_time)}`,
        `DTEND:${formatIcsDateTime(ev.event_date, ev.end_time)}`,
        `SUMMARY:${escapeIcsText(ev.title)}`,
      )
      if (ev.note)
        eventLines.push(`DESCRIPTION:${escapeIcsText(ev.note)}`)
      eventLines.push('END:VEVENT')
      eventCount += 1
      continue
    }

    if (ev.repeat_days?.length) {
      const targetDows = new Set(ev.repeat_days)
      const firstDate = findFirstMatchingDateInWeek(weekMonday, targetDows)
      const byDays = sortIcsByDays(ev.repeat_days.map(jsDowToIcsByDay))
      if (!byDays.length)
        continue

      eventLines.push(
        'BEGIN:VEVENT',
        `UID:private-${ev.id}@sroknh.timetable`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${formatIcsDateTime(firstDate, ev.start_time)}`,
        `DTEND:${formatIcsDateTime(firstDate, ev.end_time)}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byDays.join(',')}`,
        `SUMMARY:${escapeIcsText(ev.title)}`,
      )
      if (ev.note)
        eventLines.push(`DESCRIPTION:${escapeIcsText(ev.note)}`)
      eventLines.push('END:VEVENT')
      eventCount += 1
    }
  }

  return {
    content: wrapVCalendar(eventLines, calendarName),
    eventCount,
  }
}
