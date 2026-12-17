export const CLASS_DAY_OPTIONS = [
  { key: 'Mon', label: 'Mon', full: 'Monday' },
  { key: 'Tue', label: 'Tue', full: 'Tuesday' },
  { key: 'Wed', label: 'Wed', full: 'Wednesday' },
  { key: 'Thu', label: 'Thu', full: 'Thursday' },
  { key: 'Fri', label: 'Fri', full: 'Friday' },
  { key: 'Sat', label: 'Sat', full: 'Saturday' },
  { key: 'Sun', label: 'Sun', full: 'Sunday' },
] as const

export type ClassDayKey = (typeof CLASS_DAY_OPTIONS)[number]['key']

const DAY_ORDER: ReadonlyArray<ClassDayKey> = CLASS_DAY_OPTIONS.map(d => d.key)

const DAY_ALIASES: Array<{ pattern: RegExp, key: ClassDayKey }> = [
  { pattern: /\bmon(?:day)?\b/i, key: 'Mon' },
  { pattern: /\btue(?:s|sday)?\b/i, key: 'Tue' },
  { pattern: /\bwed(?:nesday)?\b/i, key: 'Wed' },
  { pattern: /\bthu(?:r|rs|rsday)?\b/i, key: 'Thu' },
  { pattern: /\bfri(?:day)?\b/i, key: 'Fri' },
  { pattern: /\bsat(?:urday)?\b/i, key: 'Sat' },
  { pattern: /\bsun(?:day)?\b/i, key: 'Sun' },
]

const SINGLE_DAY_MAP: Record<string, ClassDayKey> = {
  mon: 'Mon',
  monday: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  sat: 'Sat',
  saturday: 'Sat',
  sun: 'Sun',
  sunday: 'Sun',
}

const DEFAULT_SCHEDULE: { days: ClassDayKey[], startTime: string, endTime: string } = {
  days: ['Mon', 'Wed', 'Fri'],
  startTime: '16:00',
  endTime: '17:00',
}

export const CLASS_DAY_TO_JS_DOW: Record<ClassDayKey, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

export const JS_DOW_TO_CLASS_DAY: Record<number, ClassDayKey> = {
  0: 'Sun',
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
}

export function sortClassDays(days: Iterable<ClassDayKey>): ClassDayKey[] {
  const picked = new Set(days)
  return DAY_ORDER.filter(day => picked.has(day))
}

export function formatClockTime(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!match)
    return hhmm.trim()

  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59)
    return hhmm.trim()

  const period = hours >= 12 ? 'PM' : 'AM'
  const h12 = hours % 12 === 0 ? 12 : hours % 12
  return `${h12}:${String(minutes).padStart(2, '0')} ${period}`
}

export function formatClassDays(days: Iterable<ClassDayKey>): string {
  const sorted = sortClassDays(days)
  if (sorted.length === 0)
    return ''
  if (sorted.length === 7)
    return 'Every day'
  if (sorted.length === 5 && sorted.join(',') === 'Mon,Tue,Wed,Thu,Fri')
    return 'Mon–Fri'
  if (sorted.length === 2 && sorted[0] === 'Sat' && sorted[1] === 'Sun')
    return 'Sat & Sun'
  if (sorted.length === 2)
    return `${sorted[0]} & ${sorted[1]}`
  return sorted.join(', ')
}

export function formatClassSchedule(
  days: Iterable<ClassDayKey>,
  startTime: string,
  endTime: string,
): string {
  const daysText = formatClassDays(days)
  if (!daysText || !startTime.trim() || !endTime.trim())
    return ''
  return `${daysText} · ${formatClockTime(startTime)} – ${formatClockTime(endTime)}`
}

interface ParsedTimeToken {
  hour: number
  minute: number
  mer?: 'am' | 'pm'
}

function to24HourMinutes(token: ParsedTimeToken, fallbackMer?: 'am' | 'pm'): number | null {
  const mer = token.mer ?? fallbackMer
  let h = token.hour
  if (h < 0 || h > 23 || token.minute < 0 || token.minute > 59)
    return null

  if (mer === 'am') {
    if (h > 12)
      return null
    h = h === 12 ? 0 : h
  }
  else if (mer === 'pm') {
    if (h > 12)
      return null
    h = h === 12 ? 12 : h + 12
  }
  return h * 60 + token.minute
}

function minutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes))
  const h = Math.floor(clamped / 60)
  const m = clamped % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function parseScheduleParts(raw: string | null | undefined): {
  days: ClassDayKey[] | null
  startTime: string | null
  endTime: string | null
} {
  const text = String(raw || '').trim()
  if (!text)
    return { days: null, startTime: null, endTime: null }

  const pickedDays = new Set<ClassDayKey>()

  if (/\b(?:every\s*day|daily)\b/i.test(text)) {
    for (const day of DAY_ORDER)
      pickedDays.add(day)
  }
  else {
    const rangeRegex = /\b(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s*(?:[\-–—]|to)\s*(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/gi
    for (const match of text.matchAll(rangeRegex)) {
      const startKey = SINGLE_DAY_MAP[match[1]?.toLowerCase() ?? '']
      const endKey = SINGLE_DAY_MAP[match[2]?.toLowerCase() ?? '']
      if (startKey && endKey) {
        const startIdx = DAY_ORDER.indexOf(startKey)
        const endIdx = DAY_ORDER.indexOf(endKey)
        if (startIdx !== -1 && endIdx !== -1 && startIdx <= endIdx) {
          for (let i = startIdx; i <= endIdx; i++) {
            const key = DAY_ORDER[i]
            if (key)
              pickedDays.add(key)
          }
        }
      }
    }

    for (const alias of DAY_ALIASES) {
      if (alias.pattern.test(text))
        pickedDays.add(alias.key)
    }
  }

  let startTime: string | null = null
  let endTime: string | null = null

  const timeRangeRegex = /(\d{1,2})(?::(\d{2}))?\s*(?:(am|pm)\s*)?(?:[\-–—]|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
  const timeMatch = timeRangeRegex.exec(text)
  if (timeMatch) {
    const startTok: ParsedTimeToken = {
      hour: Number(timeMatch[1]),
      minute: timeMatch[2] ? Number(timeMatch[2]) : 0,
      mer: timeMatch[3]?.toLowerCase() as 'am' | 'pm' | undefined,
    }
    const endTok: ParsedTimeToken = {
      hour: Number(timeMatch[4]),
      minute: timeMatch[5] ? Number(timeMatch[5]) : 0,
      mer: timeMatch[6]?.toLowerCase() as 'am' | 'pm' | undefined,
    }

    let inferredStartMer = startTok.mer
    if (!inferredStartMer && endTok.mer) {
      const candidateSame = to24HourMinutes(startTok, endTok.mer)
      const endVal = to24HourMinutes(endTok)
      if (
        candidateSame !== null
        && endVal !== null
        && candidateSame < endVal
        && !(startTok.hour < 12 && endTok.hour === 12 && endTok.mer === 'pm')
      ) {
        inferredStartMer = endTok.mer
      }
      else {
        inferredStartMer = endTok.mer === 'pm' ? 'am' : 'pm'
      }
    }

    const startMins = to24HourMinutes(startTok, inferredStartMer)
    const endMins = to24HourMinutes(endTok)
    if (startMins !== null && endMins !== null && endMins > startMins) {
      startTime = minutesToHhmm(startMins)
      endTime = minutesToHhmm(endMins)
    }
  }

  return {
    days: pickedDays.size > 0 ? sortClassDays(pickedDays) : null,
    startTime,
    endTime,
  }
}

export function tryParseClassSchedule(raw: string | null | undefined): {
  days: ClassDayKey[]
  startTime: string
  endTime: string
} | null {
  const parts = parseScheduleParts(raw)
  if (!parts.days || !parts.startTime || !parts.endTime)
    return null
  return {
    days: parts.days,
    startTime: parts.startTime,
    endTime: parts.endTime,
  }
}

export function parseClassSchedule(raw: string | null | undefined): {
  days: ClassDayKey[]
  startTime: string
  endTime: string
} {
  const parts = parseScheduleParts(raw)
  return {
    days: parts.days ?? [...DEFAULT_SCHEDULE.days],
    startTime: parts.startTime ?? DEFAULT_SCHEDULE.startTime,
    endTime: parts.endTime ?? DEFAULT_SCHEDULE.endTime,
  }
}
