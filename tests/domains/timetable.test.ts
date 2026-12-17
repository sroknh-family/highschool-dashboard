import type { ClassDTO, TimetableEventDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createTimetableEventSchema, updateTimetableEventSchema } from '#shared/schemas/timetable'
import { tryParseClassSchedule } from '#shared/utils/classSchedule'
import {
  expandClassOccurrencesForDates,
  expandCustomOccurrencesForDates,
  getMondayOfWeek,
  getWeekDates,
  markOverlappingOccurrences,
  shiftRepeatDays,
} from '#shared/utils/timetable'
import { describe, expect, it, vi } from 'vitest'
import {
  createTimetableEvent,
  deleteTimetableEvent,
  listTimetableEvents,
  updateTimetableEvent,
} from '../../server/services/timetable.service'

vi.mock('h3', () => ({
  createError: (input: { statusCode?: number, message?: string }) => {
    const err = new Error(input.message || 'Error') as Error & { statusCode?: number }
    err.statusCode = input.statusCode ?? 500
    return err
  },
}))

function createMockTimetableSupabase(opts: { missingTable?: boolean } = {}): {
  supabase: SupabaseClient
  rows: Array<Record<string, any>>
} {
  const rows: Array<Record<string, any>> = []
  let seq = 1

  function buildQuery() {
    if (opts.missingTable) {
      const missingErr = { code: '42P01', message: 'relation "public.timetable_events" does not exist' }
      const chain: Record<string, any> = {
        select: () => chain,
        insert: () => chain,
        update: () => chain,
        delete: () => chain,
        eq: () => chain,
        order: () => chain,
        single: async () => ({ data: null, error: missingErr }),
        maybeSingle: async () => ({ data: null, error: missingErr }),
        then: (resolve: (val: any) => void) => resolve({ data: null, error: missingErr }),
      }
      return chain
    }

    let op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    let insertPayload: Record<string, any> | null = null
    let updatePayload: Record<string, any> | null = null
    const eqFilters: Array<[string, any]> = []

    const applyFilters = () =>
      rows.filter(row => eqFilters.every(([col, val]) => row[col] === val))

    const chain: Record<string, any> = {
      select: () => chain,
      order: () => chain,
      eq: (col: string, val: any) => {
        eqFilters.push([col, val])
        return chain
      },
      insert: (payload: Record<string, any>) => {
        op = 'insert'
        insertPayload = payload
        return chain
      },
      update: (payload: Record<string, any>) => {
        op = 'update'
        updatePayload = payload
        return chain
      },
      delete: () => {
        op = 'delete'
        return chain
      },
      single: async () => {
        if (op === 'insert' && insertPayload) {
          const now = new Date().toISOString()
          const created = {
            id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
            created_at: now,
            updated_at: now,
            ...insertPayload,
          }
          rows.push(created)
          return { data: { ...created }, error: null }
        }
        const matched = applyFilters()[0]
        if (!matched)
          return { data: null, error: { code: 'PGRST116', message: 'No rows found' } }
        return { data: { ...matched }, error: null }
      },
      maybeSingle: async () => {
        if (op === 'update' && updatePayload) {
          const matched = applyFilters()[0]
          if (!matched)
            return { data: null, error: null }
          Object.assign(matched, updatePayload)
          return { data: { ...matched }, error: null }
        }
        if (op === 'delete') {
          const matched = applyFilters()[0]
          if (!matched)
            return { data: null, error: null }
          const idx = rows.indexOf(matched)
          if (idx >= 0)
            rows.splice(idx, 1)
          return { data: { id: matched.id }, error: null }
        }
        const matched = applyFilters()[0]
        return { data: matched ? { ...matched } : null, error: null }
      },
      then: (resolve: (val: any) => void) => {
        resolve({ data: applyFilters().map(r => ({ ...r })), error: null })
      },
    }
    return chain
  }

  return {
    rows,
    supabase: {
      from: () => buildQuery(),
    } as unknown as SupabaseClient,
  }
}

function makeClass(overrides: Partial<ClassDTO> = {}): ClassDTO {
  return {
    id: 'cls-1',
    subject: 'Chemistry',
    grade: 'Grade 10',
    group_name: 'Group A',
    teacher_name: 'Teacher Dara',
    schedule_time: 'Mon, Wed, Fri · 4:00 PM – 5:00 PM',
    price: 25,
    currency: 'USD',
    description: null,
    active: true,
    documentCount: 0,
    studentCount: 12,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('tryParseClassSchedule', () => {
  it('parses valid schedules and returns null for empty or unparseable ones', () => {
    expect(tryParseClassSchedule('Mon, Wed, Fri · 4:00 PM – 5:00 PM')).toEqual({
      days: ['Mon', 'Wed', 'Fri'],
      startTime: '16:00',
      endTime: '17:00',
    })
    expect(tryParseClassSchedule('Mon–Fri · 7:00 AM – 8:30 AM')).toEqual({
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      startTime: '07:00',
      endTime: '08:30',
    })
    expect(tryParseClassSchedule('Sat & Sun · 14:00 – 15:30')).toEqual({
      days: ['Sat', 'Sun'],
      startTime: '14:00',
      endTime: '15:30',
    })
    expect(tryParseClassSchedule('')).toBeNull()
    expect(tryParseClassSchedule('Flexible arrangement')).toBeNull()
    expect(tryParseClassSchedule('Mon · 5:00 PM – 4:00 PM')).toBeNull()
  })
})

describe('timetable utilities', () => {
  it('computes Monday-first weeks and shifts repeat days across week boundaries', () => {
    // 2026-12-17 is a Thursday -> Monday is 2026-12-14
    const monday = getMondayOfWeek('2026-12-17')
    expect(monday).toBe('2026-12-14')
    expect(getWeekDates(monday)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ])

    expect(shiftRepeatDays([1, 6], 2)).toEqual([1, 3])
    expect(shiftRepeatDays([0, 1], -1)).toEqual([0, 6])
  })

  it('expands active classes only (locked) and lists unparseable active classes separately', () => {
    const dates = getWeekDates('2026-12-14')
    const unpaid = new Map([['cls-1', 3]])
    const classes = [
      makeClass({ id: 'cls-1', subject: 'Chemistry', active: true }),
      makeClass({ id: 'cls-2', subject: 'Mathematic', active: false }),
      makeClass({ id: 'cls-3', subject: 'Mathematic', active: true, schedule_time: 'TBD' }),
    ]

    const { occurrences, unscheduledClasses } = expandClassOccurrencesForDates(classes, dates, unpaid)
    expect(occurrences).toHaveLength(3) // Mon, Wed, Fri
    expect(occurrences.every(o => o.locked && o.kind === 'class' && o.color === 'emerald' && o.unpaidCount === 3)).toBe(true)
    expect(unscheduledClasses.map(c => c.id)).toEqual(['cls-3'])
  })

  it('expands one-off and weekly custom events and flags overlaps without blocking', () => {
    const dates = getWeekDates('2026-12-14')
    const customEvents: TimetableEventDTO[] = [
      {
        id: 'ev-1',
        teacher_id: 'teacher-a',
        title: 'Exam Supervision',
        note: 'Room 201',
        color: 'amber',
        start_time: '16:30',
        end_time: '17:30',
        event_date: '2026-12-14', // Overlaps Mon 16:00-17:00 class
        repeat_days: null,
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
      {
        id: 'ev-2',
        teacher_id: 'teacher-a',
        title: 'Dinner Break',
        note: null,
        color: 'slate',
        start_time: '17:00',
        end_time: '18:00',
        event_date: null,
        repeat_days: [3], // Wed touching 16:00-17:00 (no overlap!)
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
    ]

    const classOccs = expandClassOccurrencesForDates([makeClass()], dates).occurrences
    const customOccs = expandCustomOccurrencesForDates(customEvents, dates)
    const marked = markOverlappingOccurrences([...classOccs, ...customOccs])

    const monClass = marked.find(o => o.id === 'class:cls-1:2026-12-14')
    const monCustom = marked.find(o => o.id === 'custom:ev-1:2026-12-14')
    const wedClass = marked.find(o => o.id === 'class:cls-1:2026-12-16')
    const wedCustom = marked.find(o => o.id === 'custom:ev-2:2026-12-16')

    expect(monClass?.hasConflict).toBe(true)
    expect(monCustom?.hasConflict).toBe(true)
    expect(wedClass?.hasConflict).toBe(false)
    expect(wedCustom?.hasConflict).toBe(false)
  })
})

describe('timetable Zod schemas', () => {
  it('validates time order and XOR between event_date and repeat_days', () => {
    expect(createTimetableEventSchema.safeParse({
      title: 'Meeting',
      color: 'blue',
      start_time: '09:00',
      end_time: '10:00',
      event_date: '2026-12-17',
    }).success).toBe(true)

    expect(createTimetableEventSchema.safeParse({
      title: 'Weekly Rest',
      color: 'rose',
      start_time: '12:00',
      end_time: '13:00',
      repeat_days: [1, 3, 5],
    }).success).toBe(true)

    // end_time <= start_time
    expect(createTimetableEventSchema.safeParse({
      title: 'Invalid',
      start_time: '10:00',
      end_time: '10:00',
      event_date: '2026-12-17',
    }).success).toBe(false)

    // Both event_date and repeat_days set
    expect(createTimetableEventSchema.safeParse({
      title: 'Invalid XOR',
      start_time: '10:00',
      end_time: '11:00',
      event_date: '2026-12-17',
      repeat_days: [1],
    }).success).toBe(false)

    // Neither set
    expect(createTimetableEventSchema.safeParse({
      title: 'Missing schedule',
      start_time: '10:00',
      end_time: '11:00',
    }).success).toBe(false)

    // Update rejecting both null
    expect(updateTimetableEventSchema.safeParse({
      event_date: null,
      repeat_days: null,
    }).success).toBe(false)
  })
})

describe('timetable.service teacher isolation & graceful migration handling', () => {
  it('prevents a second teacher account from reading, updating, or deleting another teacher block', async () => {
    const { supabase } = createMockTimetableSupabase()
    const teacherA = '11111111-1111-4111-8111-111111111111'
    const teacherB = '22222222-2222-4222-8222-222222222222'

    const created = await createTimetableEvent(supabase, teacherA, {
      title: 'Private Part-time Job',
      note: 'Afternoon shift',
      color: 'violet',
      start_time: '13:00',
      end_time: '15:00',
      event_date: null,
      repeat_days: [2, 4],
    })

    const listA = await listTimetableEvents(supabase, teacherA)
    expect(listA.items).toHaveLength(1)
    expect(listA.items[0]?.id).toBe(created.id)

    const listB = await listTimetableEvents(supabase, teacherB)
    expect(listB.items).toHaveLength(0)

    await expect(
      updateTimetableEvent(supabase, teacherB, created.id, { title: 'Hijacked' }),
    ).rejects.toMatchObject({ statusCode: 404 })

    await expect(
      deleteTimetableEvent(supabase, teacherB, created.id),
    ).rejects.toMatchObject({ statusCode: 404 })

    // Teacher A's record remains completely intact
    const listAAfter = await listTimetableEvents(supabase, teacherA)
    expect(listAAfter.items).toHaveLength(1)
    expect(listAAfter.items[0]?.title).toBe('Private Part-time Job')
  })

  it('handles missing migration 0015 gracefully', async () => {
    const { supabase } = createMockTimetableSupabase({ missingTable: true })
    const teacherA = '11111111-1111-4111-8111-111111111111'

    const res = await listTimetableEvents(supabase, teacherA)
    expect(res).toEqual({ items: [], migrationMissing: true })

    await expect(
      createTimetableEvent(supabase, teacherA, {
        title: 'Test',
        color: 'blue',
        start_time: '08:00',
        end_time: '09:00',
        event_date: '2026-12-17',
      }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })
})
