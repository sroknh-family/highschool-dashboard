import {
  formatClassDays,
  formatClassSchedule,
  formatClockTime,
  parseClassSchedule,
} from '#shared/utils/classSchedule'
import { describe, expect, it } from 'vitest'

describe('classSchedule helpers', () => {
  it('formats 24h times into readable 12h clock times', () => {
    expect(formatClockTime('16:00')).toBe('4:00 PM')
    expect(formatClockTime('08:30')).toBe('8:30 AM')
    expect(formatClockTime('12:00')).toBe('12:00 PM')
    expect(formatClockTime('00:00')).toBe('12:00 AM')
  })

  it('formats ticked days and full schedules canonically', () => {
    expect(formatClassDays(['Fri', 'Mon', 'Wed'])).toBe('Mon, Wed, Fri')
    expect(formatClassDays(['Fri', 'Thu', 'Wed', 'Tue', 'Mon'])).toBe('Mon–Fri')
    expect(formatClassDays(['Sun', 'Sat'])).toBe('Sat & Sun')
    expect(formatClassDays(['Sun', 'Sat', 'Fri', 'Thu', 'Wed', 'Tue', 'Mon'])).toBe('Every day')

    expect(formatClassSchedule(['Mon', 'Wed'], '18:00', '19:30')).toBe('Mon & Wed · 6:00 PM – 7:30 PM')
    expect(formatClassSchedule([], '16:00', '17:00')).toBe('')
  })

  it('parses legacy free-text schedules and formatted schedules back cleanly', () => {
    expect(parseClassSchedule('mon-fri 4-5pm')).toEqual({
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      startTime: '16:00',
      endTime: '17:00',
    })

    expect(parseClassSchedule('Mon & Wed 18:00–19:30')).toEqual({
      days: ['Mon', 'Wed'],
      startTime: '18:00',
      endTime: '19:30',
    })

    expect(parseClassSchedule('Every day · 8:00 AM – 9:30 AM')).toEqual({
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      startTime: '08:00',
      endTime: '09:30',
    })

    expect(parseClassSchedule('Mon & Tue · 11:00 – 12:30 PM')).toEqual({
      days: ['Mon', 'Tue'],
      startTime: '11:00',
      endTime: '12:30',
    })

    expect(parseClassSchedule('')).toEqual({
      days: ['Mon', 'Wed', 'Fri'],
      startTime: '16:00',
      endTime: '17:00',
    })
  })
})
