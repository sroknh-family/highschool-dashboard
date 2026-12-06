import { AUTH_CACHE_TTL_MS } from '~/composables/useAuth'

/**
 * app/middleware/auth.ts
 *
 * Client-side and SSR route guard. Caches the /api/auth/me response for 60s
 * on client route switches so clicking sidebar tabs never blocks on a redundant
 * network call, while always validating fresh on SSR, /login, and /pending.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const requestFetch = useRequestFetch()
  const fetchedAt = useState<number>('auth-me-fetched-at', () => 0)

  const path = to.path
  const isRoot = path === '/'
  const isAdmin = path.startsWith('/admin')
  const isStudent = path.startsWith('/student')
  const isPending = path === '/pending'
  const isLogin = path === '/login'

  const { data: user } = await useAsyncData<{ role: string, status: string } | null>(
    'auth-me',
    async () => {
      const result = await requestFetch<{ role: string, status: string }>('/api/auth/me').catch(() => null)
      fetchedAt.value = Date.now()
      return result
    },
    {
      server: true,
      dedupe: 'defer',
      getCachedData(key, nuxtApp) {
        if (!import.meta.client || isPending || isLogin)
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

  if (user.value?.status === 'rejected') {
    return navigateTo('/403')
  }

  if (isRoot) {
    if (!user.value)
      return navigateTo('/login')
    if (user.value.status === 'pending')
      return navigateTo('/pending')
    if (user.value.status === 'approved')
      return navigateTo(user.value.role === 'admin' ? '/admin' : '/student')
    return navigateTo('/403')
  }

  if (isLogin) {
    if (user.value?.status === 'approved') {
      return navigateTo(user.value.role === 'admin' ? '/admin' : '/student')
    }
    if (user.value?.status === 'pending') {
      return navigateTo('/pending')
    }
    return
  }

  if (!user.value) {
    return navigateTo('/login')
  }

  if (isPending) {
    if (user.value.status === 'approved') {
      return navigateTo(user.value.role === 'admin' ? '/admin' : '/student')
    }
    return
  }

  if (user.value.status !== 'approved') {
    return navigateTo('/pending')
  }

  if (isAdmin && user.value.role !== 'admin') {
    return navigateTo('/student')
  }

  if (isStudent && user.value.role === 'admin') {
    return navigateTo('/admin')
  }
})
