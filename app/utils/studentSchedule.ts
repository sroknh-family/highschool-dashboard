import type { ClassSummaryDTO, ScheduleSlotDTO } from '#shared/types/domain'
import { CLASS_DAY_OPTIONS, parseClassSchedule } from '#shared/utils/classSchedule'

export interface StudentSession {
  id: string
  day: number
  startTime: string
  endTime: string
  classroom?: ClassSummaryDTO
  room?: string | null
}

export function cambodiaClock(now: Date) {
  // Use an ISO date and clock in the school's timezone, independent of the device.
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Phnom_Penh',
    dateStyle: 'short',
    timeStyle: 'short',
  }).formatToParts(now)
  const part = (key: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === key)?.value
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  }
}

export function offsetSchoolDate(date: string, offset: number) {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + offset)
  return day.toISOString().slice(0, 10)
}

export function schoolWeekday(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

export function getStudentSessions(classes: ClassSummaryDTO[], slots: ScheduleSlotDTO[] = []): StudentSession[] {
  const classSessions = classes.flatMap((classroom) => {
    const schedule = parseClassSchedule(classroom.schedule_time, true)
    return schedule?.days.map((day) => {
      const weekday = (CLASS_DAY_OPTIONS.findIndex(option => option.key === day) + 1) % 7
      return { id: `${classroom.id}-${weekday}`, day: weekday, classroom, startTime: schedule.startTime, endTime: schedule.endTime }
    }) ?? []
  })
  const schoolSessions = slots.map(slot => ({
    id: slot.id,
    day: slot.weekday,
    startTime: slot.start_time.slice(0, 5),
    endTime: slot.end_time.slice(0, 5),
    room: slot.room,
  }))
  return [...classSessions, ...schoolSessions].sort((a, b) => a.startTime.localeCompare(b.startTime))
}

export function nextStudentSession(sessions: StudentSession[], date: string, time: string) {
  for (let offset = 0; offset <= 7; offset++) {
    const candidateDate = offsetSchoolDate(date, offset)
    const session = sessions.find(item => item.day === schoolWeekday(candidateDate) && (offset > 0 || item.startTime >= time))
    if (session)
      return { session, date: candidateDate }
  }
  return null
}

export function studentSubjectTone(subject: string) {
  const tones = ['blue', 'violet', 'mint', 'peach']
  const hash = Array.from(subject.trim().toLowerCase()).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0)
  return tones[hash % tones.length]
}
