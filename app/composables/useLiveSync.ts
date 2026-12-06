import type { LivePulseDTO, LiveTopic } from '#shared/types/domain'

export type LiveSyncStatus = 'connecting' | 'live' | 'paused' | 'offline'

const POLL_MS = 4_000
const BACKOFF_MS = 15_000

const topicListeners = new Map<LiveTopic, Set<() => void>>()
const liveStatus = ref<LiveSyncStatus>('connecting')

let started = false
let subscriberCount = 0
let pollTimer: ReturnType<typeof setTimeout> | undefined
let inFlight = false
let hasBaseline = false
let lastRevisions: Partial<Record<LiveTopic, string>> = {}
let lastLocalMutationAt = 0
let channel: BroadcastChannel | null = null

const TOPIC_CACHE_PREFIXES: Record<LiveTopic, string[]> = {
  approvals: ['admin-approvals', 'admin-summary'],
  students: ['admin-students', 'student-', 'admin-approvals', 'payments-', 'admin-summary'],
  payments: ['payments-', 'student-', 'admin-summary'],
  announcements: ['admin-announcements', 'student-announcements', 'admin-summary'],
  documents: ['admin-documents', 'student-documents', 'admin-classes', 'student-classes'],
  schedule: ['admin-schedule', 'student-schedule'],
  classes: ['admin-classes', 'student-classes', 'admin-documents', 'student-documents', 'admin-students', 'student-', 'payments-', 'admin-summary', 'admin-approvals'],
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

function scheduleNext(delayMs: number) {
  if (!import.meta.client || subscriberCount <= 0)
    return
  if (pollTimer)
    clearTimeout(pollTimer)
  pollTimer = setTimeout(() => {
    void pollPulse()
  }, delayMs)
}

async function pollPulse() {
  if (!import.meta.client || subscriberCount <= 0)
    return

  if (document.hidden) {
    liveStatus.value = 'paused'
    return
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    liveStatus.value = 'offline'
    scheduleNext(BACKOFF_MS)
    return
  }

  if (inFlight)
    return

  inFlight = true
  const pollStartedAt = Date.now()
  try {
    const pulse = await $fetch<LivePulseDTO>('/api/live/pulse')
    const staleAgainstLocalMutation = pollStartedAt < lastLocalMutationAt
    const changed: LiveTopic[] = []

    if (hasBaseline && !staleAgainstLocalMutation) {
      for (const [key, nextHash] of Object.entries(pulse.revisions)) {
        const topic = key as LiveTopic
        if (nextHash && lastRevisions[topic] !== nextHash) {
          changed.push(topic)
        }
      }
    }

    lastRevisions = { ...pulse.revisions }
    hasBaseline = true
    liveStatus.value = 'live'

    if (changed.length > 0 && !staleAgainstLocalMutation) {
      invalidateTopics(changed)
      dispatchTopicCallbacks(changed)
    }

    scheduleNext(POLL_MS)
  }
  catch (err: any) {
    const statusCode = err?.statusCode ?? err?.response?.status
    if (statusCode === 401 || statusCode === 403) {
      liveStatus.value = 'paused'
      return
    }
    liveStatus.value = 'offline'
    scheduleNext(BACKOFF_MS)
  }
  finally {
    inFlight = false
  }
}

function handleVisibilityOrFocus() {
  if (!import.meta.client || subscriberCount <= 0)
    return
  if (document.hidden) {
    if (pollTimer) {
      clearTimeout(pollTimer)
      pollTimer = undefined
    }
    liveStatus.value = 'paused'
    return
  }
  void pollPulse()
}

function handleOnline() {
  if (!import.meta.client || subscriberCount <= 0 || document.hidden)
    return
  void pollPulse()
}

function startEngine() {
  if (!import.meta.client || started)
    return
  started = true

  document.addEventListener('visibilitychange', handleVisibilityOrFocus)
  window.addEventListener('focus', handleVisibilityOrFocus)
  window.addEventListener('online', handleOnline)

  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('class-manager-live')
    channel.onmessage = (ev: MessageEvent<{ topics?: LiveTopic[] }>) => {
      const topics = ev.data?.topics
      if (!Array.isArray(topics) || topics.length === 0)
        return
      invalidateTopics(topics)
      dispatchTopicCallbacks(topics)
    }
  }

  void pollPulse()
}

function stopEngine() {
  if (!import.meta.client || !started)
    return
  started = false
  if (pollTimer) {
    clearTimeout(pollTimer)
    pollTimer = undefined
  }
  document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
  window.removeEventListener('focus', handleVisibilityOrFocus)
  window.removeEventListener('online', handleOnline)
  channel?.close()
  channel = null
  hasBaseline = false
  lastRevisions = {}
}

/** Record that a local optimistic mutation is starting so in-flight polls don't revert it. */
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

/** Reactive connection indicator for layout headers. */
export function useLiveStatus() {
  return {
    status: readonly(liveStatus),
  }
}

/**
 * Subscribe a page's refresh handler to one or more live backend topics.
 * Uses a single shared visibility-aware pulse loop per browser tab.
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
