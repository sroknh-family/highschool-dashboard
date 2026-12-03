/**
 * app/middleware/auth.ts
 *
 * Client-side and SSR route guard.  This is a UX convenience layer only –
 * the REAL security is enforced server-side by `requireUser()` in every
 * API route.
 *
 * Rules:
 *  - /         : redirect by session (none -> /login, rejected -> /403, pending -> /pending, admin -> /admin, student -> /student)
 *  - /admin/** : must be approved admin
 *  - /student/**: must be approved (student; admins redirected to /admin)
 *  - /pending  : must have an active pending session
 *  - /login    : redirect away if already authenticated
 */
export default defineNuxtRouteMiddleware(async (to) => {
  // useRequestFetch() forwards the incoming Cookie header during SSR so
  // /api/auth/me sees the session cookie on the very first page load.
  const requestFetch = useRequestFetch()

  const { data: user } = await useAsyncData<{ role: string, status: string } | null>(
    'auth-me',
    () => requestFetch<{ role: string, status: string }>('/api/auth/me').catch(() => null),
    { server: true },
  )

  const path = to.path
  const isRoot = path === '/'
  const isAdmin = path.startsWith('/admin')
  const isStudent = path.startsWith('/student')
  const isPending = path === '/pending'
  const isLogin = path === '/login'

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
    // Already logged in → redirect to their area
    if (user.value?.status === 'approved') {
      return navigateTo(user.value.role === 'admin' ? '/admin' : '/student')
    }
    if (user.value?.status === 'pending') {
      return navigateTo('/pending')
    }
    return // allow through to login page
  }

  if (!user.value) {
    return navigateTo('/login')
  }

  if (isPending) {
    if (user.value.status === 'approved') {
      return navigateTo(user.value.role === 'admin' ? '/admin' : '/student')
    }
    return // pending users can see /pending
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
