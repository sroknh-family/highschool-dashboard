import type { LivePulseDTO, LiveTopic, WsServerMessage } from '#shared/types/domain'

export type LiveSyncStatus = 'connecting' | 'live' | 'paused' | 'offline'

const HEARTBEAT_MS = 20_000
const INITIAL_RETRY_MS = 1_000
const MAX_RETRY_MS = 15_000
const FALLBACK_POLL_MS = 5_000

const topicListeners = new Map<LiveTopic, Set<() => void>>()
const authChangeListeners = new Set<() => void>()
const liveStatus = ref<LiveSyncStatus>('connecting')

let started = false
let subscriberCount = 0
let ws: WebSocket | null = null
let heartbeatTimer: ReturnType<typeof setInterval> | undefined
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let pollTimer: ReturnType<typeof setTimeout> | undefined
let retryDelayMs = INITIAL_RETRY_MS
let consecutiveWsFailures = 0
let hasConnectedOnce = false
let pollInFlight = false
let pollHasBaseline = false
let lastRevisions: Partial<Record<LiveTopic, string>> = {}
let lastLocalMutationAt = 0
let authRevoked = false
let channel: BroadcastChannel | null = null

const TOPIC_CACHE_PREFIXES: Record<LiveTopic, string[]> = {
  approvals: ['admin-approvals', 'admin-class-requests', 'admin-pending-class-requests', 'student-class-catalog', 'admin-summary'],
  students: ['admin-students', 'student-', 'admin-approvals', 'admin-class-requests', 'payments-', 'admin-summary', 'admin-reports-', 'student-me'],
  payments: ['payments-', 'student-', 'admin-summary', 'admin-reports-', 'student-me'],
  announcements: ['admin-announcements', 'student-announcements', 'admin-summary'],
  documents: ['admin-documents', 'student-documents', 'admin-document-folders', 'student-document-folders', 'admin-classes', 'student-classes', 'admin-summary'],
  schedule: ['admin-schedule', 'student-schedule'],
  classes: ['admin-classes', 'student-classes', 'admin-class-requests', 'admin-pending-class-requests', 'student-class-catalog', 'admin-documents', 'student-documents', 'admin-document-folders', 'student-document-folders', 'admin-students', 'student-', 'payments-', 'admin-summary', 'admin-approvals', 'admin-reports-', 'student-me'],
  settings: ['school-settings-api', 'payments-', 'admin-summary', 'student-me'],
}

function invalidateTopics(topics: LiveTopic[]) {
  for (const topic of topics) {
    for (const prefix of TOPIC_CACHE_PREFIXES[topic]) {
      invalidateFetchCache(prefix)
    }
  }
}

function dispatchTopicCallbacks(topics: LiveTopic[]) {
  const callbacks = new Set<() => void>()
  for (const topic of topics) {
    const set = topicListeners.get(topic)
    if (!set)
      continue
    for (const cb of set)
      callbacks.add(cb)
  }
  for (const cb of callbacks)
    cb()
}

function dispatchAuthCallbacks() {
  for (const cb of Array.from(authChangeListeners)) {
    cb()
  }
}

function clearTimers() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = undefined
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = undefined
  }
}

function stopFallbackPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = undefined
  }
  pollHasBaseline = false
  lastRevisions = {}
}

function scheduleFallbackPoll(delayMs = FALLBACK_POLL_MS) {
  if (!import.meta.client || subscriberCount <= 0 || authRevoked)
    return
  if (ws && ws.readyState === WebSocket.OPEN)
    return
  if (pollTimer)
    clearTimeout(pollTimer)
  pollTimer = setTimeout(() => {
    void pollPulseFallback()
  }, delayMs)
}

async function pollPulseFallback() {
  if (!import.meta.client || subscriberCount <= 0 || authRevoked)
    return
  if (ws && ws.readyState === WebSocket.OPEN)
    return
  if (document.hidden || (typeof navigator !== 'undefined' && navigator.onLine === false))
    return
  if (pollInFlight)
    return

  pollInFlight = true
  const pollStartedAt = Date.now()
  try {
    const pulse = await $fetch<LivePulseDTO>('/api/live/pulse')
    const staleAgainstLocalMutation = pollStartedAt < lastLocalMutationAt
    const changed: LiveTopic[] = []

    if (pollHasBaseline && !staleAgainstLocalMutation) {
      for (const [key, nextHash] of Object.entries(pulse.revisions)) {
        const topic = key as LiveTopic
        if (nextHash && lastRevisions[topic] !== nextHash) {
          changed.push(topic)
        }
      }
    }

    lastRevisions = { ...pulse.revisions }
    pollHasBaseline = true

    if (changed.length > 0 && !staleAgainstLocalMutation) {
      invalidateTopics(changed)
      dispatchTopicCallbacks(changed)
    }

    scheduleFallbackPoll(FALLBACK_POLL_MS)
  }
  catch (err: any) {
    const statusCode = err?.statusCode ?? err?.response?.status
    if (statusCode === 401 || statusCode === 403)
      return
    scheduleFallbackPoll(MAX_RETRY_MS)
  }
  finally {
    pollInFlight = false
  }
}

function buildWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/api/ws`
}

function startHeartbeat() {
  if (heartbeatTimer)
    clearInterval(heartbeatTimer)
  heartbeatTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN && !document.hidden) {
      try {
        ws.send(JSON.stringify({ type: 'ping' }))
      }
      catch {}
    }
  }, HEARTBEAT_MS)
}

function scheduleReconnect() {
  if (!import.meta.client || subscriberCount <= 0 || authRevoked)
    return
  if (document.hidden || (typeof navigator !== 'undefined' && navigator.onLine === false))
    return
  if (reconnectTimer)
    clearTimeout(reconnectTimer)

  const delay = retryDelayMs
  retryDelayMs = Math.min(MAX_RETRY_MS, retryDelayMs * 2)
  reconnectTimer = setTimeout(() => {
    connectWebSocket()
  }, delay)
}

function refreshSubscribedTopics() {
  const activeTopics = Array.from(topicListeners.keys())
  if (activeTopics.length === 0)
    return
  invalidateTopics(activeTopics)
  dispatchTopicCallbacks(activeTopics)
}

function connectWebSocket() {
  if (!import.meta.client || subscriberCount <= 0 || authRevoked)
    return
  if (typeof WebSocket === 'undefined') {
    liveStatus.value = 'offline'
    scheduleFallbackPoll()
    return
  }
  if (document.hidden) {
    liveStatus.value = 'paused'
    return
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    liveStatus.value = 'offline'
    return
  }
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING))
    return

  liveStatus.value = 'connecting'
  let socket: WebSocket
  try {
    socket = new WebSocket(buildWsUrl())
  }
  catch {
    consecutiveWsFailures++
    liveStatus.value = 'offline'
    if (consecutiveWsFailures >= 3)
      scheduleFallbackPoll()
    scheduleReconnect()
    return
  }

  ws = socket

  socket.onopen = () => {
    if (ws !== socket)
      return
    startHeartbeat()
  }

  socket.onmessage = (ev) => {
    if (ws !== socket)
      return
    let msg: WsServerMessage | null = null
    try {
      msg = JSON.parse(String(ev.data)) as WsServerMessage
    }
    catch {
      return
    }
    if (!msg)
      return

    if (msg.type === 'ready') {
      const wasReconnect = hasConnectedOnce
      hasConnectedOnce = true
      consecutiveWsFailures = 0
      retryDelayMs = INITIAL_RETRY_MS
      liveStatus.value = 'live'
      stopFallbackPolling()
      if (wasReconnect) {
        refreshSubscribedTopics()
        dispatchAuthCallbacks()
      }
      return
    }

    if (msg.type === 'topics') {
      if (!Array.isArray(msg.topics) || msg.topics.length === 0)
        return
      if (msg.ts < lastLocalMutationAt)
        return
      invalidateTopics(msg.topics)
      dispatchTopicCallbacks(msg.topics)
      return
    }

    if (msg.type === 'auth_changed') {
      invalidateFetchCache('admin-approvals')
      if (Array.isArray(msg.topics) && msg.topics.length > 0 && msg.ts >= lastLocalMutationAt) {
        invalidateTopics(msg.topics)
        dispatchTopicCallbacks(msg.topics)
      }
      dispatchAuthCallbacks()
    }
  }

  socket.onclose = (ev) => {
    if (ws === socket)
      ws = null
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = undefined
    }

    if (ev.code === 4401 || ev.code === 4403) {
      authRevoked = true
      liveStatus.value = 'paused'
      stopFallbackPolling()
      dispatchAuthCallbacks()
      return
    }

    consecutiveWsFailures++
    liveStatus.value = document.hidden ? 'paused' : 'offline'
    if (consecutiveWsFailures >= 3)
      scheduleFallbackPoll()
    scheduleReconnect()
  }

  socket.onerror = () => {
    // onclose handles cleanup and reconnect backoff
  }
}

function handleVisibilityOrFocus() {
  if (!import.meta.client || subscriberCount <= 0 || authRevoked)
    return
  if (document.hidden) {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = undefined
    }
    if (pollTimer) {
      clearTimeout(pollTimer)
      pollTimer = undefined
    }
    liveStatus.value = 'paused'
    return
  }

  if (ws && ws.readyState === WebSocket.OPEN) {
    liveStatus.value = 'live'
    try {
      ws.send(JSON.stringify({ type: 'ping' }))
    }
    catch {}
    return
  }

  retryDelayMs = INITIAL_RETRY_MS
  connectWebSocket()
}

function handleOnline() {
  if (!import.meta.client || subscriberCount <= 0 || document.hidden || authRevoked)
    return
  retryDelayMs = INITIAL_RETRY_MS
  connectWebSocket()
}

function startEngine() {
  if (!import.meta.client || started)
    return
  started = true
  authRevoked = false

  document.addEventListener('visibilitychange', handleVisibilityOrFocus)
  window.addEventListener('focus', handleVisibilityOrFocus)
  window.addEventListener('online', handleOnline)

  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('class-manager-live')
    channel.onmessage = (ev: MessageEvent<{ topics?: LiveTopic[], authChanged?: boolean }>) => {
      const topics = ev.data?.topics
      if (Array.isArray(topics) && topics.length > 0) {
        invalidateTopics(topics)
        dispatchTopicCallbacks(topics)
      }
      if (ev.data?.authChanged) {
        dispatchAuthCallbacks()
      }
    }
  }

  connectWebSocket()
}

function stopEngine() {
  if (!import.meta.client || !started)
    return
  started = false
  clearTimers()
  stopFallbackPolling()
  if (ws) {
    try {
      ws.close(1000, 'No active subscribers')
    }
    catch {}
    ws = null
  }
  document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
  window.removeEventListener('focus', handleVisibilityOrFocus)
  window.removeEventListener('online', handleOnline)
  channel?.close()
  channel = null
  hasConnectedOnce = false
  consecutiveWsFailures = 0
  retryDelayMs = INITIAL_RETRY_MS
}

/** Record that a local optimistic mutation is starting so delayed pushes don't revert it. */
export function markLocalMutation() {
  if (!import.meta.client)
    return
  lastLocalMutationAt = Date.now()
}

/**
 * Notify other open browser tabs in 0ms over BroadcastChannel after a mutation,
 * while invalidating related client caches cleanly.
 */
export function notifyLiveChange(topics: LiveTopic[]) {
  if (!import.meta.client || topics.length === 0)
    return
  lastLocalMutationAt = Date.now()
  invalidateTopics(topics)
  channel?.postMessage({ topics })
}

/** Background connection state (no UI badge shown unless explicitly read). */
export function useLiveStatus() {
  return {
    status: readonly(liveStatus),
  }
}

/**
 * Subscribe a page's refresh handler to real-time WebSocket topic events.
 */
export function useLiveTopics(
  topics: LiveTopic[],
  onChanged: () => void | Promise<void>,
) {
  if (!import.meta.client)
    return

  const handler = () => {
    void onChanged()
  }

  onMounted(() => {
    subscriberCount++
    for (const topic of topics) {
      let set = topicListeners.get(topic)
      if (!set) {
        set = new Set()
        topicListeners.set(topic, set)
      }
      set.add(handler)
    }
    startEngine()
  })

  onBeforeUnmount(() => {
    for (const topic of topics) {
      const set = topicListeners.get(topic)
      if (!set)
        continue
      set.delete(handler)
      if (set.size === 0) {
        topicListeners.delete(topic)
      }
    }
    subscriberCount = Math.max(0, subscriberCount - 1)
    if (subscriberCount === 0) {
      stopEngine()
    }
  })
}

/**
 * Subscribe to real-time account approval/role/revocation updates over WebSocket.
 */
export function useLiveAuthChanged(onChanged: () => void | Promise<void>) {
  if (!import.meta.client)
    return

  const handler = () => {
    void onChanged()
  }

  onMounted(() => {
    subscriberCount++
    authChangeListeners.add(handler)
    startEngine()
  })

  onBeforeUnmount(() => {
    authChangeListeners.delete(handler)
    subscriberCount = Math.max(0, subscriberCount - 1)
    if (subscriberCount === 0) {
      stopEngine()
    }
  })
}
