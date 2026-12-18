import { describe, expect, it } from 'vitest'
import {
  deliverEventToPeer,
  extractBroadcastFromPhoenixFrame,
  filterTopicsForUser,
  parseCookieValue,
  REALTIME_CHANNEL,
  REALTIME_EVENT,
  registerLocalPeer,
  unregisterLocalPeer,
} from '../../server/utils/realtime'

describe('realtime websocket utilities', () => {
  it('parses cookie values from multi-cookie headers', () => {
    const header = 'foo=bar; session=jwt.token%3D123; sidebar_state=true'
    expect(parseCookieValue(header, 'session')).toBe('jwt.token=123')
    expect(parseCookieValue(header, 'sidebar_state')).toBe('true')
    expect(parseCookieValue(header, 'missing')).toBeNull()
    expect(parseCookieValue(undefined, 'session')).toBeNull()
  })

  it('filters live topics based on role and approval status', () => {
    const allTopics = ['approvals', 'students', 'payments', 'classes', 'documents', 'announcements', 'schedule', 'settings', 'timetable', 'classes'] as const

    expect(filterTopicsForUser([...allTopics], 'admin', 'approved')).toEqual([
      'approvals',
      'students',
      'payments',
      'classes',
      'documents',
      'announcements',
      'schedule',
      'settings',
      'timetable',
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

  it('extracts valid broadcast payloads from Supabase Phoenix frames including targetUserIds and authChanged', () => {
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
          targetUserIds: ['user-1', 'user-2', 'user-1'],
          authChanged: true,
          ts: 1796538000000,
        },
      },
    })

    expect(extractBroadcastFromPhoenixFrame(frame)).toEqual({
      id: 'evt-1',
      topics: ['classes', 'documents'],
      targetUserId: 'user-1',
      targetUserIds: ['user-1', 'user-2'],
      authChanged: true,
      ts: 1796538000000,
    })

    expect(extractBroadcastFromPhoenixFrame(JSON.stringify({
      topic: 'phoenix',
      event: 'phx_reply',
      payload: { status: 'ok' },
    }))).toBeNull()

    expect(extractBroadcastFromPhoenixFrame('not-json')).toBeNull()
  })

  it('delivers targeted student payment and profile updates without closing WS or leaking to other students', () => {
    const adminSent: string[] = []
    const stuASent: string[] = []
    const stuBSent: string[] = []
    let stuAClosed = false
    let stuARevoked = false

    const adminPeer = registerLocalPeer(
      { id: 'rt-admin', send: data => adminSent.push(data) },
      { userId: 'admin-1', role: 'admin', status: 'approved' },
    )
    const stuAPeer = registerLocalPeer(
      {
        id: 'rt-stu-a',
        send: data => stuASent.push(data),
        close: () => {
          stuAClosed = true
        },
      },
      {
        userId: 'stu-a',
        role: 'student',
        status: 'approved',
        onRevoke: () => {
          stuARevoked = true
        },
      },
    )
    const stuBPeer = registerLocalPeer(
      { id: 'rt-stu-b', send: data => stuBSent.push(data) },
      { userId: 'stu-b', role: 'student', status: 'approved' },
    )

    try {
      deliverEventToPeer(adminPeer, {
        id: 'evt-pay-1',
        topics: ['approvals', 'payments', 'students'],
        targetUserId: 'stu-a',
        ts: 1796538001000,
      })
      deliverEventToPeer(stuAPeer, {
        id: 'evt-pay-1',
        topics: ['approvals', 'timetable', 'payments', 'students'],
        targetUserId: 'stu-a',
        ts: 1796538001000,
      })
      deliverEventToPeer(stuBPeer, {
        id: 'evt-pay-1',
        topics: ['approvals', 'payments', 'students'],
        targetUserId: 'stu-a',
        ts: 1796538001000,
      })

      expect(JSON.parse(adminSent[0]!)).toEqual({
        type: 'topics',
        topics: ['approvals', 'payments', 'students'],
        ts: 1796538001000,
      })
      // Student A receives 'payments' & 'students' (never 'approvals') and WS stays open
      expect(JSON.parse(stuASent[0]!)).toEqual({
        type: 'topics',
        topics: ['payments', 'students'],
        ts: 1796538001000,
      })
      expect(stuAClosed).toBe(false)
      expect(stuARevoked).toBe(false)
      // Student B receives nothing (no leak)
      expect(stuBSent).toHaveLength(0)

      // Multi-target batch push (invoice generation)
      deliverEventToPeer(stuAPeer, {
        id: 'evt-pay-batch',
        topics: ['payments'],
        targetUserIds: ['stu-a'],
        ts: 1796538002000,
      })
      deliverEventToPeer(stuBPeer, {
        id: 'evt-pay-batch',
        topics: ['payments'],
        targetUserIds: ['stu-a'],
        ts: 1796538002000,
      })
      expect(stuASent).toHaveLength(2)
      expect(stuBSent).toHaveLength(0)

      // Explicit authChanged: true sends auth_changed, invokes onRevoke, and closes socket with 1012
      let closedCode: number | undefined
      const revokePeer = registerLocalPeer(
        {
          id: 'rt-stu-revoke',
          send: () => {},
          close: (code) => {
            closedCode = code
          },
        },
        {
          userId: 'stu-c',
          role: 'student',
          status: 'approved',
          onRevoke: () => {
            stuARevoked = true
          },
        },
      )
      deliverEventToPeer(revokePeer, {
        id: 'evt-auth-revoke',
        topics: ['approvals'],
        targetUserId: 'stu-c',
        authChanged: true,
        ts: 1796538003000,
      })
      expect(closedCode).toBe(1012)
      expect(stuARevoked).toBe(true)
    }
    finally {
      unregisterLocalPeer('rt-admin')
      unregisterLocalPeer('rt-stu-a')
      unregisterLocalPeer('rt-stu-b')
      unregisterLocalPeer('rt-stu-revoke')
    }
  })
})
