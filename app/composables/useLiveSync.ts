import type { LivePulseDTO, LiveTopic, WsServerMessage } from '#shared/types/domain'

export type LiveSyncStatus = 'connecting' | 'live' | 'paused' | 'offline'

const HEARTBEAT_MS = 20_000
const INITIAL_RETRY_MS = 1_000
const MAX_RETRY_MS = 15_000
const FALLBACK_POLL_MS = 5_000

const topicListeners = new Map<LiveTopic, Set<() => void>>()
const localTopicListeners = new Map<LiveTopic, Set<() => void>>()
const authChangeListeners = new Set<() => void>()
const liveStatus = ref<LiveSyncStatus>('connecting')

const LOCAL_ECHO_SUPPRESS_MS = 1_200
const PONG_TIMEOUT_MS = 6_000

let started = false
let subscriberCount = 0
let ws: WebSocket | null = null
let heartbeatTimer: ReturnType<typeof setInterval> | undefined
let pongTimer: ReturnType<typeof setTimeout> | undefined
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let pollTimer: ReturnType<typeof setTimeout> | undefined
let hiddenAt = 0
let retryDelayMs = INITIAL_RETRY_MS
let consecutiveWsFailures = 0
let wsUpstreamOk = false
let hasConnectedOnce = false
let pollInFlight = false
let pollHasBaseline = false
let lastRevisions: Partial<Record<LiveTopic, string>> = {}
let lastLocalMutationAt = 0
let lastUntypedLocalMutationAt = 0
const lastLocalMutationByTopic = new Map<LiveTopic, number>()
let authRevoked = false
let channel: BroadcastChannel | null = null

const TOPIC_CACHE_PREFIXES: Record<LiveTopic, string[]> = {
  approvals: ['admin-approvals', 'admin-class-requests', 'admin-pending-class-requests', 'student-class-catalog', 'admin-summary'],
  students: ['admin-students', 'student-', 'admin-approvals', 'admin-class-requests', 'student-class-catalog', 'payments-', 'admin-summary', 'admin-reports-', 'student-me'],
  payments: ['payments-', 'student-', 'admin-summary', 'admin-reports-', 'student-me'],
  announcements: ['admin-announcements', 'student-announcements', 'admin-summary'],
  documents: ['admin-documents', 'student-documents', 'admin-document-folders', 'student-document-folders', 'admin-classes', 'student-classes', 'admin-summary'],
  schedule: ['admin-schedule', 'student-schedule', 'admin-summary'],
  classes: ['admin-classes', 'student-classes', 'admin-class-requests', 'admin-pending-class-requests', 'student-class-catalog', 'admin-documents', 'student-documents', 'admin-document-folders', 'student-document-folders', 'admin-students', 'student-', 'payments-', 'admin-summary', 'admin-approvals', 'admin-reports-', 'student-me', 'admin-timetable-overrides', 'student-timetable-overrides'],
  settings: ['school-settings-api', 'payments-', 'admin-summary', 'admin-reports-', 'student-me'],
  timetable: ['admin-timetable'],
}

function invalidateTopics(topics: LiveTopic[]) {
  for (const topic of topics) {
    for (const prefix of TOPIC_CACHE_PREFIXES[topic]) {
      invalidateFetchCache(prefix)
    }
  }
}

function dispatchTopicCallbacks(topics: LiveTopic[], opts: { includeLocalOnly?: boolean } = {}) {
  const callbacks = new Set<() => void>()
  for (const topic of topics) {
    if (!opts.includeLocalOnly) {
      const set = topicListeners.get(topic)
      if (set) {
        for (const cb of set)
          callbacks.add(cb)
      }
    }
    const localSet = localTopicListeners.get(topic)
    if (localSet) {
      for (const cb of localSet)
        callbacks.add(cb)
    }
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
  if (pongTimer) {
    clearTimeout(pongTimer)
    pongTimer = undefined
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
  if (ws && ws.readyState === WebSocket.OPEN && wsUpstreamOk)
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
  if (ws && ws.readyState === WebSocket.OPEN && wsUpstreamOk)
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

function clearPongWatchdog() {
  if (pongTimer) {
    clearTimeout(pongTimer)
    pongTimer = undefined
  }
}

function sendPingWithWatchdog() {
  if (!ws || ws.readyState !== WebSocket.OPEN || document.hidden)
    return
  const socket = ws
  try {
    socket.send(JSON.stringify({ type: 'ping' }))
  }
  catch {
    return
  }
  clearPongWatchdog()
  pongTimer = setTimeout(() => {
    pongTimer = undefined
    if (ws !== socket)
      return
    ws = null
    try {
      socket.close(4000, 'Heartbeat timeout')
    }
    catch {}
    liveStatus.value = 'offline'
    scheduleFallbackPoll(500)
    scheduleReconnect()
  }, PONG_TIMEOUT_MS)
}

function startHeartbeat() {
  if (heartbeatTimer)
    clearInterval(heartbeatTimer)
  heartbeatTimer = setInterval(() => {
    sendPingWithWatchdog()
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
  invalidateTopics(Object.keys(TOPIC_CACHE_PREFIXES) as LiveTopic[])
  const activeTopics = [...new Set([...topicListeners.keys(), ...localTopicListeners.keys()])]
  if (activeTopics.length === 0)
    return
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
  wsUpstreamOk = false
  let socket: WebSocket
  try {
    socket = new WebSocket(buildWsUrl())
  }
  catch {
    consecutiveWsFailures++
    liveStatus.value = 'offline'
    if (consecutiveWsFailures >= 1)
      scheduleFallbackPoll(2_000)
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
      clearPongWatchdog()
      const wasReconnect = hasConnectedOnce
      hasConnectedOnce = true
      consecutiveWsFailures = 0
      retryDelayMs = INITIAL_RETRY_MS
      wsUpstreamOk = msg.upstreamOk !== false
      liveStatus.value = 'live'
      if (!wsUpstreamOk) {
        scheduleFallbackPoll(2_000)
      }
      else {
        stopFallbackPolling()
      }
      if (wasReconnect) {
        refreshSubscribedTopics()
        dispatchAuthCallbacks()
      }
      return
    }

    if (msg.type === 'pong') {
      clearPongWatchdog()
      if (typeof msg.upstreamOk === 'boolean') {
        wsUpstreamOk = msg.upstreamOk
      }
      if (msg.upstreamOk === false) {
        scheduleFallbackPoll(2_000)
      }
      else if (msg.upstreamOk === true) {
        stopFallbackPolling()
      }
      return
    }

    if (msg.type === 'topics') {
      if (!Array.isArray(msg.topics) || msg.topics.length === 0)
        return
      const now = Date.now()
      const freshTopics = msg.topics.filter(
        topic => now - Math.max(lastUntypedLocalMutationAt, lastLocalMutationByTopic.get(topic) ?? 0) >= LOCAL_ECHO_SUPPRESS_MS,
      )
      if (freshTopics.length === 0)
        return
      invalidateTopics(freshTopics)
      dispatchTopicCallbacks(freshTopics)
      return
    }

    if (msg.type === 'auth_changed') {
      invalidateFetchCache('admin-approvals')
      if (Array.isArray(msg.topics) && msg.topics.length > 0) {
        const now = Date.now()
        const freshTopics = msg.topics.filter(
          topic => now - Math.max(lastUntypedLocalMutationAt, lastLocalMutationByTopic.get(topic) ?? 0) >= LOCAL_ECHO_SUPPRESS_MS,
        )
        if (freshTopics.length > 0) {
          invalidateTopics(freshTopics)
          dispatchTopicCallbacks(freshTopics)
        }
      }
      dispatchAuthCallbacks()
    }
  }

  socket.onclose = (ev) => {
    if (ws === socket) {
      ws = null
      wsUpstreamOk = false
    }
    clearPongWatchdog()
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
    if (consecutiveWsFailures >= 1)
      scheduleFallbackPoll(2_000)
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
    if (!hiddenAt)
      hiddenAt = Date.now()
    clearPongWatchdog()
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

  const wasHiddenMs = hiddenAt ? Date.now() - hiddenAt : 0
  hiddenAt = 0
  if (wasHiddenMs >= 3_000) {
    refreshSubscribedTopics()
  }

  if (ws && ws.readyState === WebSocket.OPEN) {
    liveStatus.value = 'live'
    if (!wsUpstreamOk) {
      scheduleFallbackPoll(500)
    }
    sendPingWithWatchdog()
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
  wsUpstreamOk = false
  consecutiveWsFailures = 0
  retryDelayMs = INITIAL_RETRY_MS
}

/** Record that a local optimistic mutation is starting so delayed pushes don't revert it. */
export function markLocalMutation(topics?: LiveTopic[]) {
  if (!import.meta.client)
    return
  const now = Date.now()
  lastLocalMutationAt = now
  if (Array.isArray(topics) && topics.length > 0) {
    for (const topic of topics)
      lastLocalMutationByTopic.set(topic, now)
  }
  else {
    lastUntypedLocalMutationAt = now
  }
}

/** Whether a local mutation in this tab occurred within the given window (client clock). */
export function wasRecentLocalMutation(windowMs = 2_500): boolean {
  if (!import.meta.client)
    return false
  return Date.now() - lastLocalMutationAt < windowMs
}

/**
 * Notify other open browser tabs in 0ms over BroadcastChannel after a mutation,
 * while invalidating related client caches cleanly and waking layout-level local listeners.
 */
export function notifyLiveChange(topics: LiveTopic[]) {
  if (!import.meta.client || topics.length === 0)
    return
  const now = Date.now()
  lastLocalMutationAt = now
  for (const topic of topics)
    lastLocalMutationByTopic.set(topic, now)
  invalidateTopics(topics)
  dispatchTopicCallbacks(topics, { includeLocalOnly: true })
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
  opts: { includeLocal?: boolean } = {},
) {
  if (!import.meta.client)
    return

  const handler = () => {
    void onChanged()
  }
  const targetMap = opts.includeLocal ? localTopicListeners : topicListeners

  onMounted(() => {
    subscriberCount++
    for (const topic of topics) {
      let set = targetMap.get(topic)
      if (!set) {
        set = new Set()
        targetMap.set(topic, set)
      }
      set.add(handler)
    }
    startEngine()
  })

  onBeforeUnmount(() => {
    for (const topic of topics) {
      const set = targetMap.get(topic)
      if (!set)
        continue
      set.delete(handler)
      if (set.size === 0) {
        targetMap.delete(topic)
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
