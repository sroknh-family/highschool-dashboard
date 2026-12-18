import type { LiveTopic, UserRole, UserStatus, WsServerMessage } from '#shared/types/domain'
import type { H3Event } from 'h3'
import { runInBackground } from './background'

export const REALTIME_CHANNEL = 'class-manager-sync'
export const REALTIME_EVENT = 'topics_changed'

const STUDENT_SAFE_TOPICS: ReadonlySet<LiveTopic> = new Set([
  'announcements',
  'documents',
  'schedule',
  'classes',
  'settings',
])

const MAX_TARGET_USER_IDS = 250

export interface RealtimeBroadcastPayload {
  id: string
  topics: LiveTopic[]
  targetUserId?: string | null
  targetUserIds?: string[] | null
  authChanged?: boolean
  ts: number
}

export interface WsPeerLike {
  id: string
  send: (data: string) => unknown
  close?: (code?: number, reason?: string) => unknown
}

export interface LocalPeerEntry {
  peer: WsPeerLike
  userId: string
  role: UserRole
  status: UserStatus
  seenIds: Set<string>
  onRevoke?: () => void
}

const localPeers = new Map<string, LocalPeerEntry>()

export function parseCookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader || !name)
    return null

  const parts = cookieHeader.split(';')
  for (const part of parts) {
    const idx = part.indexOf('=')
    if (idx === -1)
      continue
    const key = part.slice(0, idx).trim()
    if (key !== name)
      continue
    const rawVal = part.slice(idx + 1).trim()
    if (!rawVal)
      return null
    try {
      return decodeURIComponent(rawVal)
    }
    catch {
      return rawVal
    }
  }
  return null
}

export function filterTopicsForUser(
  topics: LiveTopic[],
  role: UserRole,
  status: UserStatus,
): LiveTopic[] {
  if (status !== 'approved')
    return []

  const unique = [...new Set(topics)]
  if (role === 'admin')
    return unique

  if (role === 'student')
    return unique.filter(topic => STUDENT_SAFE_TOPICS.has(topic))

  return []
}

export function extractBroadcastFromPhoenixFrame(raw: string): RealtimeBroadcastPayload | null {
  try {
    const parsed = JSON.parse(raw) as {
      event?: string
      payload?: {
        event?: string
        payload?: Partial<RealtimeBroadcastPayload>
      }
    }
    if (parsed?.event !== 'broadcast' || parsed?.payload?.event !== REALTIME_EVENT)
      return null

    const inner = parsed.payload?.payload
    if (!inner || !Array.isArray(inner.topics))
      return null

    const rawTargetIds = Array.isArray(inner.targetUserIds)
      ? [...new Set(inner.targetUserIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))].slice(0, MAX_TARGET_USER_IDS)
      : []

    return {
      id: typeof inner.id === 'string' && inner.id ? inner.id : '',
      topics: inner.topics as LiveTopic[],
      targetUserId: typeof inner.targetUserId === 'string' && inner.targetUserId.trim() ? inner.targetUserId : null,
      targetUserIds: rawTargetIds.length > 0 ? rawTargetIds : null,
      authChanged: Boolean(inner.authChanged),
      ts: typeof inner.ts === 'number' && Number.isFinite(inner.ts) ? inner.ts : Date.now(),
    }
  }
  catch {
    return null
  }
}

export function registerLocalPeer(
  peer: WsPeerLike,
  meta: { userId: string, role: UserRole, status: UserStatus, onRevoke?: () => void },
): LocalPeerEntry {
  const entry: LocalPeerEntry = {
    peer,
    userId: meta.userId,
    role: meta.role,
    status: meta.status,
    seenIds: new Set<string>(),
    onRevoke: meta.onRevoke,
  }
  localPeers.set(peer.id, entry)
  return entry
}

export function unregisterLocalPeer(peerId: string) {
  localPeers.delete(peerId)
}

export function deliverEventToPeer(entry: LocalPeerEntry, payload: RealtimeBroadcastPayload) {
  if (payload.id) {
    if (entry.seenIds.has(payload.id))
      return
    entry.seenIds.add(payload.id)
    if (entry.seenIds.size > 100) {
      const oldest = entry.seenIds.values().next().value
      if (oldest)
        entry.seenIds.delete(oldest)
    }
  }

  const filtered = filterTopicsForUser(payload.topics, entry.role, entry.status)
  const isTargetUser = Boolean(
    (payload.targetUserId && payload.targetUserId === entry.userId)
    || (Array.isArray(payload.targetUserIds) && payload.targetUserIds.includes(entry.userId)),
  )
  const isTargetedAuthChange = Boolean(payload.authChanged && isTargetUser)
  let msg: WsServerMessage | null = null

  if (isTargetedAuthChange) {
    msg = { type: 'auth_changed', topics: filtered, ts: payload.ts }
  }
  else if (isTargetUser && entry.role === 'student' && entry.status === 'approved') {
    const targetedStudentTopics = [...new Set(payload.topics)].filter(topic => topic !== 'approvals' && topic !== 'timetable')
    if (targetedStudentTopics.length > 0) {
      msg = { type: 'topics', topics: targetedStudentTopics, ts: payload.ts }
    }
  }
  else if (filtered.length > 0) {
    msg = { type: 'topics', topics: filtered, ts: payload.ts }
  }

  if (!msg)
    return

  try {
    entry.peer.send(JSON.stringify(msg))
  }
  catch {
    localPeers.delete(entry.peer.id)
  }

  if (isTargetedAuthChange) {
    localPeers.delete(entry.peer.id)
    try {
      entry.onRevoke?.()
    }
    catch {}
    try {
      entry.peer.close?.(1012, 'Auth changed')
    }
    catch {}
  }
}

function fanOutToLocalPeers(payload: RealtimeBroadcastPayload) {
  for (const entry of localPeers.values()) {
    deliverEventToPeer(entry, payload)
  }
}

/**
 * Push real-time topic updates to local WebSocket peers immediately and
 * broadcast via Supabase Realtime REST so all Cloudflare Workers isolates update.
 */
export function publishRealtimeTopics(
  event: H3Event,
  topics: LiveTopic[],
  opts: { targetUserId?: string | null, targetUserIds?: string[] | null, authChanged?: boolean } = {},
) {
  const uniqueTopics = [...new Set(topics)]
  const uniqueTargetUserIds = Array.isArray(opts.targetUserIds)
    ? [...new Set(opts.targetUserIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))].slice(0, MAX_TARGET_USER_IDS)
    : []

  if (uniqueTopics.length === 0 && !opts.targetUserId && uniqueTargetUserIds.length === 0)
    return

  const payload: RealtimeBroadcastPayload = {
    id: crypto.randomUUID(),
    topics: uniqueTopics,
    targetUserId: opts.targetUserId ?? null,
    targetUserIds: uniqueTargetUserIds.length > 0 ? uniqueTargetUserIds : null,
    authChanged: Boolean(opts.authChanged),
    ts: Date.now(),
  }

  fanOutToLocalPeers(payload)

  let supabaseUrl = ''
  let serviceKey = ''
  try {
    const config = useRuntimeConfig(event)
    supabaseUrl = String(config.supabaseUrl || '').trim()
    serviceKey = String(config.supabaseServiceRoleKey || '').trim()
  }
  catch {
    return
  }

  if (!supabaseUrl || !serviceKey)
    return

  const broadcastPromise = fetch(`${supabaseUrl.replace(/\/+$/, '')}/realtime/v1/api/broadcast`, {
    method: 'POST',
    headers: {
      'apikey': serviceKey,
      'Authorization': `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messages: [
        {
          topic: REALTIME_CHANNEL,
          event: REALTIME_EVENT,
          payload,
        },
      ],
    }),
  }).catch(() => {})

  runInBackground(event, broadcastPromise)
}
