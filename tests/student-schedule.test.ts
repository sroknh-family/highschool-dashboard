import { describe, expect, it } from 'vitest'
import { studentLink, studentView } from '../app/utils/studentNavigation'
import { cambodiaClock, getDatedStudentSessions, getStudentSessions, nextStudentSession } from '../app/utils/studentSchedule'

const classroom = {
  id: 'math',
  subject: 'Mathematics',
  grade: 'Grade 9',
  group_name: null,
  teacher_name: 'Dara',
  schedule_time: 'Mon & Wed · 4:00 PM – 5:00 PM',
  price: 15,
  currency: 'USD',
}

describe('student schedule and navigation', () => {
  it('uses the school date across UTC midnight and skips a class that already started', () => {
    expect(cambodiaClock(new Date('2026-12-15T18:00:00Z'))).toEqual({ date: '2026-12-16', time: '01:00' })
    const sessions = getStudentSessions([classroom])
    expect(nextStudentSession(sessions, '2026-12-16', '15:15')).toMatchObject({ date: '2026-12-16', session: { startTime: '16:00' } })
    expect(nextStudentSession(sessions, '2026-12-16', '16:01')).toMatchObject({ date: '2026-12-21' })
    expect(nextStudentSession(sessions.filter(session => session.day === 3), '2026-12-16', '16:01')).toMatchObject({ date: '2026-12-23' })
  })

  it('leaves free-form or invalid class times off the calendar', () => {
    expect(getStudentSessions(['', 'TBD', 'Afternoons 4–5pm', 'Mon afternoons', 'Mon 16:90–17:00'].map(schedule_time => ({ ...classroom, schedule_time })))).toEqual([])
  })

  it('shows a makeup class on its new date and omits the cancelled occurrence', () => {
    const sessions = getDatedStudentSessions(
      [{ ...classroom, active: true, description: null, documentCount: 0, studentCount: 1, created_at: '', updated_at: '' }],
      ['2026-12-16', '2026-12-17'],
      [{
        id: 'override',
        class_id: classroom.id,
        original_date: '2026-12-16',
        status: 'rescheduled',
        makeup_date: '2026-12-17',
        makeup_start_time: '15:30:00',
        makeup_end_time: '16:30:00',
        reason: null,
        created_at: '',
        updated_at: '',
      }],
    )
    expect(sessions).toMatchObject([{ date: '2026-12-17', startTime: '15:30' }])
    expect(nextStudentSession(sessions, '2026-12-16', '09:00')).toMatchObject({ date: '2026-12-17' })
    expect(nextStudentSession(sessions, '2026-12-17', '16:00')).toBeNull()
  })

  it('preserves the checkout return and directly linked portal sections', () => {
    expect(studentView('classes', 'tran-123')).toBe('tuition')
    expect(studentView('documents', undefined)).toBe('documents')
    expect(studentView('unknown', undefined)).toBe('home')
    expect(studentLink('classes', { class: classroom.id })).toEqual({ path: '/student', query: { tab: 'classes', class: 'math' } })
  })
})
