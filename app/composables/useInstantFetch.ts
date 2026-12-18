import type { UseFetchOptions } from 'nuxt/app'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { shouldUseInstantCache } from '#shared/utils/fetchCache'

/**
 * Client-side timestamps for stale-while-revalidate (SWR) background refreshes.
 * Only read and written inside `import.meta.client` guards so SSR isolates stay stateless.
 */
const fetchedAtMap = new Map<string, number>()
const prefetchInFlight = new Set<string>()
const PREFETCH_FRESH_MS = 15_000

export interface InstantFetchOptions<T> {
  key: MaybeRefOrGetter<string>
  query?: UseFetchOptions<T>['query']
  watch?: UseFetchOptions<T>['watch']
  staleMs?: number
  hydrateFromPayload?: boolean
}

function getPrefetchTargets(path: string): Array<{ key: string, url: string }> {
  const clean = path.split('?')[0] || path
  switch (clean) {
    case '/admin':
      return [{ key: 'admin-summary', url: '/api/admin/summary' }]
    case '/admin/classes':
      return [{ key: 'admin-classes', url: '/api/classes' }]
    case '/admin/timetable':
      return [
        { key: 'admin-timetable', url: '/api/timetable' },
        { key: 'admin-timetable-overrides', url: '/api/timetable/overrides' },
        { key: 'admin-announcements', url: '/api/announcements' },
        { key: 'admin-classes', url: '/api/classes' },
        { key: 'admin-summary', url: '/api/admin/summary' },
      ]
    case '/admin/students':
      return [
        { key: 'admin-students', url: '/api/students' },
        { key: 'admin-classes', url: '/api/classes' },
      ]
    case '/admin/payments': {
      const month = new Date().toISOString().slice(0, 7)
      return [
        { key: `payments-${month}`, url: `/api/payments?month=${month}` },
        { key: 'admin-classes', url: '/api/classes' },
      ]
    }
    case '/admin/documents':
      return [
        { key: 'admin-documents', url: '/api/documents' },
        { key: 'admin-document-folders', url: '/api/document-folders' },
        { key: 'admin-classes', url: '/api/classes' },
      ]
    case '/admin/announcements':
      return [
        { key: 'admin-announcements', url: '/api/announcements' },
        { key: 'admin-schedule', url: '/api/schedule' },
        { key: 'admin-classes', url: '/api/classes' },
      ]
    case '/admin/approvals':
      return [
        { key: 'admin-approvals', url: '/api/approvals' },
        { key: 'admin-class-requests', url: '/api/class-requests' },
        { key: 'admin-classes', url: '/api/classes' },
      ]
    case '/admin/reports': {
      const month = new Date().toISOString().slice(0, 7)
      const from = `${month.slice(0, 4)}-01-01`
      const to = new Date().toISOString().slice(0, 10)
      return [
        { key: `admin-reports-${from}-${to}-all-all`, url: `/api/admin/reports?from=${from}&to=${to}` },
        { key: 'admin-classes', url: '/api/classes' },
      ]
    }
    case '/admin/settings':
      return [{ key: 'school-settings-api', url: '/api/settings' }]
    default:
      return []
  }
}

/** Prefetch route API payloads on sidebar hover/focus so tab switches render instantly. */
export function prefetchRouteData(path: string) {
  if (!import.meta.client)
    return

  const nuxtApp = tryUseNuxtApp()
  if (!nuxtApp)
    return

  for (const target of getPrefetchTargets(path)) {
    const lastAt = fetchedAtMap.get(target.key) ?? 0
    if (Date.now() - lastAt < PREFETCH_FRESH_MS || prefetchInFlight.has(target.key))
      continue

    prefetchInFlight.add(target.key)
    $fetch(target.url)
      .then((data) => {
        nuxtApp.payload.data[target.key] = data
        fetchedAtMap.set(target.key, Date.now())
      })
      .catch(() => {})
      .finally(() => {
        prefetchInFlight.delete(target.key)
      })
  }
}

/** Mark cached fetch keys stale so the next page visit or mount silently revalidates. */
export function invalidateFetchCache(keyOrPrefix?: string) {
  if (!import.meta.client)
    return

  if (!keyOrPrefix) {
    fetchedAtMap.clear()
    return
  }

  for (const key of Array.from(fetchedAtMap.keys())) {
    if (key === keyOrPrefix || key.startsWith(keyOrPrefix)) {
      fetchedAtMap.delete(key)
    }
  }
}

/**
 * Non-blocking stale-while-revalidate wrapper around `useFetch`:
 *  - Switches routes immediately (`lazy: true`) without blocking navigation.
 *  - Serves cached Nuxt payload on initial revisit only (`cause === 'initial'`).
 *  - Always fetches fresh data on `refresh()` (`refresh:manual`), `watch`, or invalidated keys.
 *  - Revalidates silently in the background when older than `staleMs` (default 15s).
 */
export function useInstantFetch<T>(
  request: string | (() => string),
  opts: InstantFetchOptions<T>,
) {
  const staleMs = opts.staleMs ?? 15_000
  let usedCacheOnMount = false

  const resolveKey = () => toValue(opts.key)

  const res = useFetch<T>(request, {
    key: opts.key,
    query: opts.query,
    watch: opts.watch,
    lazy: true,
    dedupe: 'cancel',
    getCachedData(key, nuxtApp, ctx) {
      if (opts.hydrateFromPayload && nuxtApp.isHydrating && (!ctx?.cause || ctx.cause === 'initial'))
        return nuxtApp.payload.data[key]
      if (!import.meta.client)
        return undefined
      if (!shouldUseInstantCache(ctx?.cause, fetchedAtMap.has(key)))
        return undefined
      const cached = nuxtApp.payload.data[key] ?? nuxtApp.static.data[key]
      if (cached !== undefined) {
        usedCacheOnMount = true
        return cached
      }
      return undefined
    },
  } as Parameters<typeof useFetch<T>>[1])

  if (import.meta.client) {
    watch(res.pending, (isPending, wasPending) => {
      if (wasPending && !isPending && !res.error.value) {
        fetchedAtMap.set(resolveKey(), Date.now())
      }
    })

    watch(resolveKey, (newKey) => {
      const lastAt = fetchedAtMap.get(newKey) ?? 0
      if (!res.pending.value && res.data.value !== undefined && Date.now() - lastAt > staleMs) {
        void res.refresh()
      }
    })

    onMounted(() => {
      const currentKey = resolveKey()
      if (usedCacheOnMount) {
        const lastAt = fetchedAtMap.get(currentKey) ?? 0
        if (Date.now() - lastAt > staleMs) {
          void res.refresh()
        }
      }
      else if (res.data.value !== undefined && !res.pending.value) {
        fetchedAtMap.set(currentKey, Date.now())
      }
    })
  }

  const refresh = async () => {
    await res.refresh()
    if (import.meta.client && !res.error.value) {
      fetchedAtMap.set(resolveKey(), Date.now())
    }
  }

  return {
    data: res.data as Ref<T | undefined>,
    pending: res.pending,
    error: res.error,
    status: res.status,
    refresh,
  }
}
