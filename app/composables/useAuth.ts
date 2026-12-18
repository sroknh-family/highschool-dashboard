/**
 * app/composables/useAuth.ts
 *
 * Fetches the current user from /api/auth/me and caches it across client
 * navigations for 60s so route transitions stay instant.
 */
export interface AuthUser {
  id: string
  name: string
  username: string
  photoUrl: string
  role: 'admin' | 'student'
  status: 'approved' | 'pending' | 'rejected'
}

export const AUTH_CACHE_TTL_MS = 60_000

export function useAuth() {
  const requestFetch = useRequestFetch()
  const fetchedAt = useState<number>('auth-me-fetched-at', () => 0)

  const { data: user, refresh: rawRefresh } = useAsyncData<AuthUser | null>(
    'auth-me',
    async () => {
      const result = await requestFetch<AuthUser>('/api/auth/me').catch(() => null)
      fetchedAt.value = Date.now()
      return result
    },
    {
      server: true,
      dedupe: 'defer',
      getCachedData(key, nuxtApp) {
        if (!import.meta.client)
          return undefined
        const cached = nuxtApp.payload.data[key] ?? nuxtApp.static.data[key]
        if (!cached)
          return undefined
        if (fetchedAt.value > 0 && Date.now() - fetchedAt.value < AUTH_CACHE_TTL_MS)
          return cached
        return undefined
      },
    },
  )

  async function refresh() {
    fetchedAt.value = 0
    await rawRefresh()
  }

  async function logout() {
    await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => {})
    fetchedAt.value = 0
    user.value = null
    clearNuxtData()
    invalidateFetchCache()
    await navigateTo('/login')
  }

  return { user, refresh, logout }
}
