import type { UseFetchOptions } from 'nuxt/app'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { shouldUseInstantCache } from '#shared/utils/fetchCache'

/**
 * Client-side timestamps for stale-while-revalidate (SWR) background refreshes.
 * Only read and written inside `import.meta.client` guards so SSR isolates stay stateless.
 */
const fetchedAtMap = new Map<string, number>()

export interface InstantFetchOptions<T> {
  key: MaybeRefOrGetter<string>
  query?: UseFetchOptions<T>['query']
  watch?: UseFetchOptions<T>['watch']
  staleMs?: number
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
