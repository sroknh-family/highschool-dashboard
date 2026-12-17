import type { AnnouncementDTO, ClassDTO, ClassSessionOverrideDTO, TimetableEventDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAnnouncementSchema } from '#shared/schemas/announcements'
import { createTimetableEventSchema, updateTimetableEventSchema, upsertClassOverrideSchema } from '#shared/schemas/timetable'
import { tryParseClassSchedule } from '#shared/utils/classSchedule'
import {
  buildFullScheduleIcs,
  buildGoogleCalendarUrl,
  buildSingleOccurrenceIcs,
} from '#shared/utils/icsExport'
import {
  expandAnnouncementOccurrencesForDates,
  expandClassOccurrencesForDates,
  expandCustomOccurrencesForDates,
  getMondayOfWeek,
  getWeekDates,
  markOverlappingOccurrences,
  shiftRepeatDays,
} from '#shared/utils/timetable'
import { describe, expect, it, vi } from 'vitest'
import {
  createAnnouncement,
  listAnnouncements,
} from '../../server/services/announcements.service'
import {
  deleteClassSessionOverride,
  listClassSessionOverrides,
  upsertClassSessionOverride,
} from '../../server/services/classOverrides.service'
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

describe('class session overrides & scheduled announcements', () => {
  it('cancels only the targeted class day without flagging conflict, and emits make-up slot on makeup_date', () => {
    const dates = getWeekDates('2026-12-14')
    const overrides: ClassSessionOverrideDTO[] = [
      {
        id: 'ov-1',
        class_id: 'cls-1',
        original_date: '2026-12-14', // Mon
        status: 'rescheduled',
        reason: 'Holiday make-up',
        makeup_date: '2026-12-19', // Sat
        makeup_start_time: '09:00',
        makeup_end_time: '10:30',
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
    ]

    const customEvents: TimetableEventDTO[] = [
      {
        id: 'ev-free',
        teacher_id: 'teacher-a',
        title: 'Dentist',
        note: null,
        color: 'blue',
        start_time: '16:00',
        end_time: '17:00',
        event_date: '2026-12-14',
        repeat_days: null,
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
    ]

    const classResult = expandClassOccurrencesForDates([makeClass()], dates, undefined, overrides)
    const customOccs = expandCustomOccurrencesForDates(customEvents, dates)
    const marked = markOverlappingOccurrences([...classResult.occurrences, ...customOccs])

    const monCancelled = marked.find(o => o.id === 'class:cls-1:2026-12-14')
    const wedActive = marked.find(o => o.id === 'class:cls-1:2026-12-16')
    const satMakeup = marked.find(o => o.id === 'makeup:ov-1:2026-12-19')
    const monCustom = marked.find(o => o.id === 'custom:ev-free:2026-12-14')

    expect(monCancelled?.cancelled).toBe(true)
    expect(monCancelled?.hasConflict).toBe(false)
    expect(monCustom?.hasConflict).toBe(false) // Freed slot does not conflict!
    expect(wedActive?.cancelled).toBe(false)
    expect(satMakeup?.kind).toBe('makeup')
    expect(satMakeup?.startTime).toBe('09:00')
    expect(satMakeup?.endTime).toBe('10:30')
    expect(satMakeup?.originalDate).toBe('2026-12-14')
  })

  it('expands published scheduled announcements (General & Class-scoped) and skips drafts or unscheduled notices', () => {
    const dates = getWeekDates('2026-12-14')
    const announcements: AnnouncementDTO[] = [
      {
        id: 'ann-gen',
        title: 'School Flag Ceremony',
        body: 'Gather at the yard by 7:15 AM.',
        category: 'general',
        class_id: null,
        classInfo: null,
        pinned: true,
        published: true,
        event_date: '2026-12-17',
        start_time: '07:00',
        end_time: '08:00',
        created_at: '2026-12-14T00:00:00Z',
      },
      {
        id: 'ann-draft',
        title: 'Hidden Draft',
        body: 'Not ready yet',
        category: 'exam',
        class_id: null,
        classInfo: null,
        pinned: false,
        published: false,
        event_date: '2026-12-17',
        start_time: '09:00',
        end_time: '10:00',
        created_at: '2026-12-14T00:00:00Z',
      },
      {
        id: 'ann-unscheduled',
        title: 'Regular Notice',
        body: 'No time slot',
        category: 'reminder',
        class_id: null,
        classInfo: null,
        pinned: false,
        published: true,
        event_date: null,
        start_time: null,
        end_time: null,
        created_at: '2026-12-14T00:00:00Z',
      },
    ]

    const occs = expandAnnouncementOccurrencesForDates(announcements, dates, { includeDrafts: false })
    expect(occs).toHaveLength(1)
    expect(occs[0]?.kind).toBe('announcement')
    expect(occs[0]?.title).toBe('School Flag Ceremony')
    expect(occs[0]?.audienceLabel).toBeNull()
  })

  it('validates upsertClassOverrideSchema and scheduled createAnnouncementSchema', () => {
    expect(upsertClassOverrideSchema.safeParse({
      class_id: '11111111-1111-4111-8111-111111111111',
      original_date: '2026-12-17',
      status: 'cancelled',
      reason: 'Holiday',
    }).success).toBe(true)

    expect(upsertClassOverrideSchema.safeParse({
      class_id: '11111111-1111-4111-8111-111111111111',
      original_date: '2026-12-17',
      status: 'rescheduled',
      makeup_date: '2026-12-19',
      makeup_start_time: '09:00',
      makeup_end_time: '10:00',
    }).success).toBe(true)

    expect(upsertClassOverrideSchema.safeParse({
      class_id: '11111111-1111-4111-8111-111111111111',
      original_date: '2026-12-17',
      status: 'rescheduled',
    }).success).toBe(false)

    expect(createAnnouncementSchema.safeParse({
      title: 'Quiz Time',
      body: 'Bring calculator',
      event_date: '2026-12-17',
      start_time: '10:00',
      end_time: '09:00',
    }).success).toBe(false)
  })

  it('scopes class overrides to student enrolled classes and posts schedule announcements', async () => {
    const classA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const classB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const adminId = '11111111-1111-4111-8111-111111111111'

    const db: Record<string, Array<Record<string, any>>> = {
      classes: [
        { id: classA, subject: 'Chemistry', grade: 'Grade 10', group_name: 'A', teacher_name: 'Dara', schedule_time: 'Mon · 4:00 PM – 5:00 PM', price: 20, currency: 'USD' },
        { id: classB, subject: 'Mathematic', grade: 'Grade 11', group_name: 'B', teacher_name: 'Dara', schedule_time: 'Tue · 4:00 PM – 5:00 PM', price: 25, currency: 'USD' },
      ],
      class_session_overrides: [],
      announcements: [],
    }
    let seq = 1

    const mockSupabase = {
      from: (table: string) => {
        const rows = db[table] ?? []
        let op: 'select' | 'upsert' | 'insert' | 'delete' = 'select'
        let payload: Record<string, any> | null = null
        const eqFilters: Array<[string, any]> = []
        const inFilters: Array<[string, any[]]> = []

        const applyFilters = () =>
          rows.filter(r =>
            eqFilters.every(([c, v]) => r[c] === v)
            && inFilters.every(([c, vals]) => vals.includes(r[c])),
          )

        const chain: Record<string, any> = {
          select: () => chain,
          order: () => chain,
          eq: (c: string, v: any) => {
            eqFilters.push([c, v])
            return chain
          },
          in: (c: string, vals: any[]) => {
            inFilters.push([c, vals])
            return chain
          },
          insert: (p: Record<string, any>) => {
            op = 'insert'
            payload = p
            return chain
          },
          upsert: (p: Record<string, any>) => {
            op = 'upsert'
            payload = p
            return chain
          },
          delete: () => {
            op = 'delete'
            return chain
          },
          single: async () => {
            const now = new Date().toISOString()
            if (op === 'upsert' && payload) {
              const existing = rows.find(r => r.class_id === payload!.class_id && r.original_date === payload!.original_date)
              if (existing) {
                Object.assign(existing, payload)
                return { data: { ...existing }, error: null }
              }
              const created = { id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`, created_at: now, ...payload }
              rows.push(created)
              return { data: { ...created }, error: null }
            }
            if (op === 'insert' && payload) {
              const created = { id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`, created_at: now, updated_at: now, ...payload }
              rows.push(created)
              return { data: { ...created }, error: null }
            }
            return { data: applyFilters()[0] ?? null, error: null }
          },
          maybeSingle: async () => {
            if (op === 'delete') {
              const matched = applyFilters()[0]
              if (!matched)
                return { data: null, error: null }
              rows.splice(rows.indexOf(matched), 1)
              return { data: { id: matched.id }, error: null }
            }
            return { data: applyFilters()[0] ?? null, error: null }
          },
          then: (resolve: (val: any) => void) => {
            resolve({ data: applyFilters().map(r => ({ ...r })), error: null })
          },
        }
        return chain
      },
    } as unknown as SupabaseClient

    const ovA = await upsertClassSessionOverride(mockSupabase, adminId, {
      class_id: classA,
      original_date: '2026-12-14',
      status: 'cancelled',
      reason: 'School trip',
      notify_announcement: true,
    })
    await upsertClassSessionOverride(mockSupabase, adminId, {
      class_id: classB,
      original_date: '2026-12-15',
      status: 'rescheduled',
      makeup_date: '2026-12-19',
      makeup_start_time: '10:00',
      makeup_end_time: '11:00',
      notify_announcement: true,
    })

    // Two schedule announcements were created for the two classes
    expect(db.announcements).toHaveLength(2)
    expect(db.announcements[0]?.class_id).toBe(classA)
    expect(db.announcements[1]?.class_id).toBe(classB)

    // Student enrolled only in classA must never see classB override
    const studentView = await listClassSessionOverrides(mockSupabase, { allowedClassIds: [classA] })
    expect(studentView.items).toHaveLength(1)
    expect(studentView.items[0]?.class_id).toBe(classA)

    // Restore classA override
    await deleteClassSessionOverride(mockSupabase, ovA.id)
    const afterRestore = await listClassSessionOverrides(mockSupabase, { allowedClassIds: [classA] })
    expect(afterRestore.items).toHaveLength(0)
  })
})

describe('icsExport & multi-class announcements', () => {
  it('builds RFC 5545 .ics calendar with RRULE, EXDATE, make-ups, notices, and excludes private blocks by default', () => {
    const classes = [
      makeClass({
        id: 'cls-1',
        subject: 'Mathematics',
        grade: 'Grade 12',
        group_name: null,
        schedule_time: 'Mon, Wed, Fri · 4:00 PM – 5:00 PM',
      }),
    ]
    const overrides: ClassSessionOverrideDTO[] = [
      {
        id: 'ov-1',
        class_id: 'cls-1',
        original_date: '2026-12-14',
        status: 'rescheduled',
        reason: 'Public holiday',
        makeup_date: '2026-12-19',
        makeup_start_time: '09:00',
        makeup_end_time: '10:30',
        created_at: '2026-12-13T00:00:00Z',
        updated_at: '2026-12-13T00:00:00Z',
      },
    ]
    const announcements: AnnouncementDTO[] = [
      {
        id: 'ann-1',
        title: 'ការប្រឡងសាកល្បងគណិតវិទ្យាប្រចាំខែសម្រាប់សិស្សថ្នាក់ទី១២ទាំងអស់នៅសប្តាហ៍នេះ',
        body: 'សូមយកម៉ាស៊ីនគិតលេខ និងប៊ិចមកជាមួយផង។',
        category: 'exam',
        class_id: null,
        classInfo: null,
        target_class_ids: ['cls-1'],
        targetClasses: [{
          id: 'cls-1',
          subject: 'Mathematics',
          grade: 'Grade 12',
          group_name: null,
          teacher_name: 'Teacher A',
          schedule_time: 'Mon, Wed, Fri · 4:00 PM – 5:00 PM',
          price: 25,
          currency: 'USD',
        }],
        pinned: true,
        published: true,
        event_date: '2026-12-18',
        start_time: '14:00',
        end_time: '15:30',
        created_at: '2026-12-13T00:00:00Z',
      },
      {
        id: 'ann-draft',
        title: 'Unpublished Draft',
        body: 'Hidden from export',
        category: 'general',
        class_id: null,
        classInfo: null,
        pinned: false,
        published: false,
        event_date: '2026-12-18',
        start_time: '16:00',
        end_time: '17:00',
        created_at: '2026-12-13T00:00:00Z',
      },
    ]
    const privateEvents: TimetableEventDTO[] = [
      {
        id: 'priv-1',
        teacher_id: 'teacher-a',
        title: 'Private Dentist Visit',
        note: 'Do not leak to students',
        color: 'slate',
        start_time: '11:00',
        end_time: '12:00',
        event_date: '2026-12-16',
        repeat_days: null,
        created_at: '2026-12-13T00:00:00Z',
        updated_at: '2026-12-13T00:00:00Z',
      },
    ]

    const studentExport = buildFullScheduleIcs({
      classes,
      overrides,
      announcements,
      referenceDate: '2026-12-14',
    })

    expect(studentExport.eventCount).toBe(3) // 1 class + 1 make-up + 1 published notice
    expect(studentExport.content).toContain('\r\n')
    expect(studentExport.content).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR')
    expect(studentExport.content).toContain('EXDATE:20261214T160000')
    expect(studentExport.content).toContain('Make-up: Mathematics · Grade 12')
    expect(studentExport.content).toContain('DTSTART:20261219T090000')
    expect(studentExport.content).toContain('DTSTART:20261218T140000')
    expect(studentExport.content).not.toContain('Unpublished Draft')
    expect(studentExport.content).not.toContain('Private Dentist Visit')

    // Every folded physical line must respect RFC 5545 75-octet limit and never contain replacement chars
    const lines = studentExport.content.split('\r\n').filter(Boolean)
    const encoder = new TextEncoder()
    for (const line of lines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75)
      expect(line).not.toContain('\uFFFD')
    }

    const teacherExport = buildFullScheduleIcs({
      classes,
      overrides,
      announcements,
      customEvents: privateEvents,
      referenceDate: '2026-12-14',
    })
    expect(teacherExport.eventCount).toBe(4)
    expect(teacherExport.content).toContain('Private Dentist Visit')
  })

  it('generates valid single-event .ics and Google Calendar deep-link URLs', () => {
    const classOcc = expandClassOccurrencesForDates([makeClass()], ['2026-12-14']).occurrences[0]!
    const singleIcs = buildSingleOccurrenceIcs(classOcc)
    expect(singleIcs).toContain('BEGIN:VCALENDAR')
    expect(singleIcs).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR')

    const googleUrl = new URL(buildGoogleCalendarUrl(classOcc))
    expect(googleUrl.origin + googleUrl.pathname).toBe('https://calendar.google.com/calendar/render')
    expect(googleUrl.searchParams.get('action')).toBe('TEMPLATE')
    expect(googleUrl.searchParams.get('dates')).toBe('20261214T160000/20261214T170000')
    expect(googleUrl.searchParams.get('recur')).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR')
  })

  it('targets multiple selected classes cleanly and scopes students to enrolled classes', async () => {
    const classA = '11111111-1111-4111-8111-111111111111'
    const classB = '22222222-2222-4222-8222-222222222222'
    const classC = '33333333-3333-4333-8333-333333333333'
    const adminId = '99999999-9999-4999-8999-999999999999'

    const db: Record<string, Array<Record<string, any>>> = {
      classes: [
        {
          id: classA,
          subject: 'Physics',
          grade: 'Grade 11',
          group_name: null,
          teacher_name: 'Teacher A',
          schedule_time: 'Mon · 4:00 PM – 5:00 PM',
          price: 25,
          currency: 'USD',
          active: true,
        },
        {
          id: classB,
          subject: 'Physics',
          grade: 'Grade 12',
          group_name: null,
          teacher_name: 'Teacher A',
          schedule_time: 'Tue · 4:00 PM – 5:00 PM',
          price: 25,
          currency: 'USD',
          active: true,
        },
        {
          id: classC,
          subject: 'Chemistry',
          grade: 'Grade 10',
          group_name: null,
          teacher_name: 'Teacher B',
          schedule_time: 'Wed · 4:00 PM – 5:00 PM',
          price: 25,
          currency: 'USD',
          active: true,
        },
      ],
      announcements: [],
    }
    let seq = 1

    const mockSupabase = {
      from(table: string) {
        const rows = db[table] ?? []
        let op: 'select' | 'insert' = 'select'
        let payload: any = null
        const filters: Array<(r: Record<string, any>) => boolean> = []
        const applyFilters = () => rows.filter(r => filters.every(fn => fn(r)))

        const chain: any = {
          select() {
            return chain
          },
          insert(obj: any) {
            op = 'insert'
            payload = obj
            return chain
          },
          eq(col: string, val: unknown) {
            filters.push(r => r[col] === val)
            return chain
          },
          order() {
            return chain
          },
          single: async () => {
            if (op === 'insert' && payload) {
              const now = new Date().toISOString()
              const created = { id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`, created_at: now, updated_at: now, ...payload }
              rows.push(created)
              return { data: { ...created }, error: null }
            }
            return { data: applyFilters()[0] ?? null, error: null }
          },
          then: (resolve: (val: any) => void) => {
            resolve({ data: applyFilters().map(r => ({ ...r })), error: null })
          },
        }
        return chain
      },
    } as unknown as SupabaseClient

    const multiNotice = await createAnnouncement(mockSupabase, adminId, {
      title: 'Physics Olympiad Workshop',
      body: 'Join room 105 with notebooks.',
      category: 'schedule',
      class_id: null,
      target_class_ids: [classA, classB],
      pinned: true,
      published: true,
      event_date: '2026-12-18',
      start_time: '15:00',
      end_time: '16:30',
    })
    await createAnnouncement(mockSupabase, adminId, {
      title: 'General School Assembly',
      body: 'All students meet in main hall.',
      category: 'general',
      class_id: null,
      target_class_ids: null,
      pinned: false,
      published: true,
      event_date: null,
      start_time: null,
      end_time: null,
    })

    expect(multiNotice.target_class_ids).toEqual([classA, classB])
    expect(multiNotice.targetClasses?.map(c => c.id)).toEqual([classA, classB])

    // Timetable block expands with both target classes as audienceLabel
    const expandedOcc = expandAnnouncementOccurrencesForDates([multiNotice], ['2026-12-18'])
    expect(expandedOcc).toHaveLength(1)
    expect(expandedOcc[0]?.audienceLabel).toContain('Physics · Grade 11')
    expect(expandedOcc[0]?.audienceLabel).toContain('Physics · Grade 12')

    // Student in classB sees multiNotice + General; student in classC sees ONLY General
    const studentBNotices = await listAnnouncements(mockSupabase, { includeDrafts: false, allowedClassIds: [classB] })
    const studentCNotices = await listAnnouncements(mockSupabase, { includeDrafts: false, allowedClassIds: [classC] })
    expect(studentBNotices.map(a => a.title)).toEqual(['Physics Olympiad Workshop', 'General School Assembly'])
    expect(studentCNotices.map(a => a.title)).toEqual(['General School Assembly'])

    // Admin filtering by classA finds the multi-class notice
    const adminFilteredA = await listAnnouncements(mockSupabase, { includeDrafts: true, classId: classA })
    expect(adminFilteredA.map(a => a.title)).toEqual(['Physics Olympiad Workshop'])
  })

  it('guards ICS export against Grade duplication, inactive class make-ups, stale EXDATEs, and deleted target classes', () => {
    const activeCls = makeClass({
      id: 'cls-active',
      subject: 'Chemistry',
      grade: 'Grade 12',
      schedule_time: 'Mon, Wed, Fri · 4:00 PM – 5:00 PM',
      active: true,
    })
    const archivedCls = makeClass({
      id: 'cls-archived',
      subject: 'Biology',
      grade: 'Grade 10',
      schedule_time: 'Tue · 4:00 PM – 5:00 PM',
      active: false,
    })

    const overrides: ClassSessionOverrideDTO[] = [
      {
        id: 'ov-stale',
        class_id: 'cls-active',
        original_date: '2026-12-07', // Earlier than DTSTART (2026-12-14)
        status: 'cancelled',
        reason: 'Old cancellation',
        makeup_date: null,
        makeup_start_time: null,
        makeup_end_time: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'ov-wrong-dow',
        class_id: 'cls-active',
        original_date: '2026-12-15', // Tuesday (not Mon/Wed/Fri)
        status: 'cancelled',
        reason: 'Mismatch day',
        makeup_date: null,
        makeup_start_time: null,
        makeup_end_time: null,
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
      {
        id: 'ov-valid',
        class_id: 'cls-active',
        original_date: '2026-12-16', // Wednesday >= DTSTART
        status: 'cancelled',
        reason: 'School trip',
        makeup_date: null,
        makeup_start_time: null,
        makeup_end_time: null,
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
      {
        id: 'ov-archived-makeup',
        class_id: 'cls-archived',
        original_date: '2026-12-15',
        status: 'rescheduled',
        reason: 'Should stay hidden',
        makeup_date: '2026-12-19',
        makeup_start_time: '10:00',
        makeup_end_time: '11:00',
        created_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-12-14T00:00:00Z',
      },
    ]

    const deletedClassNotice: AnnouncementDTO = {
      id: 'ann-deleted-cls',
      title: 'Room Swap',
      body: 'Meet in Room 202',
      category: 'schedule',
      class_id: 'cls-deleted',
      classInfo: null,
      target_class_ids: ['cls-deleted'],
      targetClasses: [],
      pinned: false,
      published: true,
      event_date: '2026-12-18',
      start_time: '15:00',
      end_time: '16:00',
      created_at: '2026-12-14T00:00:00Z',
    }

    const res = buildFullScheduleIcs({
      classes: [activeCls, archivedCls],
      overrides,
      announcements: [deletedClassNotice],
      referenceDate: '2026-12-14',
    })

    expect(res.eventCount).toBe(2) // 1 active class + 1 notice (archived make-up excluded)
    expect(res.content).not.toContain('Grade Grade 12')
    expect(res.content).toContain('EXDATE:20261216T160000')
    expect(res.content).not.toContain('EXDATE:20261207T160000')
    expect(res.content).not.toContain('EXDATE:20261215T160000')
    expect(res.content).not.toContain('Biology')
    expect(res.content).not.toContain('All Students')
    expect(res.content).toContain('Selected Class')

    const occs = expandAnnouncementOccurrencesForDates([deletedClassNotice], ['2026-12-18'])
    expect(occs).toHaveLength(1)
    expect(occs[0]?.audienceLabel).toBe('Selected class')
  })
})
