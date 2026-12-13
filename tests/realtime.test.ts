import { describe, expect, it } from 'vitest'
import {
  extractBroadcastFromPhoenixFrame,
  filterTopicsForUser,
  parseCookieValue,
  REALTIME_CHANNEL,
  REALTIME_EVENT,
} from '../server/utils/realtime'

describe('realtime websocket utilities', () => {
  it('parses cookie values from multi-cookie headers', () => {
    const header = 'foo=bar; session=jwt.token%3D123; sidebar_state=true'
    expect(parseCookieValue(header, 'session')).toBe('jwt.token=123')
    expect(parseCookieValue(header, 'sidebar_state')).toBe('true')
    expect(parseCookieValue(header, 'missing')).toBeNull()
    expect(parseCookieValue(undefined, 'session')).toBeNull()
  })

  it('filters live topics based on role and approval status', () => {
    const allTopics = ['approvals', 'students', 'payments', 'classes', 'documents', 'announcements', 'schedule', 'attendance', 'settings', 'classes'] as const

    expect(filterTopicsForUser([...allTopics], 'admin', 'approved')).toEqual([
      'approvals',
      'students',
      'payments',
      'classes',
      'documents',
      'announcements',
      'schedule',
      'attendance',
      'settings',
    ])

    expect(filterTopicsForUser([...allTopics], 'student', 'approved')).toEqual([
      'classes',
      'documents',
      'announcements',
      'schedule',
      'settings',
    ])

    expect(filterTopicsForUser([...allTopics], 'student', 'pending')).toEqual([])
    expect(filterTopicsForUser([...allTopics], 'admin', 'rejected')).toEqual([])
  })

  it('extracts valid broadcast payloads from Supabase Phoenix frames', () => {
    const frame = JSON.stringify({
      topic: `realtime:${REALTIME_CHANNEL}`,
      event: 'broadcast',
      payload: {
        event: REALTIME_EVENT,
        type: 'broadcast',
        payload: {
          id: 'evt-1',
          topics: ['classes', 'documents'],
          targetUserId: 'user-1',
          ts: 1796538000000,
        },
      },
    })

    expect(extractBroadcastFromPhoenixFrame(frame)).toEqual({
      id: 'evt-1',
      topics: ['classes', 'documents'],
      targetUserId: 'user-1',
      ts: 1796538000000,
    })

    expect(extractBroadcastFromPhoenixFrame(JSON.stringify({
      topic: 'phoenix',
      event: 'phx_reply',
      payload: { status: 'ok' },
    }))).toBeNull()

    expect(extractBroadcastFromPhoenixFrame('not-json')).toBeNull()
  })
})
