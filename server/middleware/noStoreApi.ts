export default defineEventHandler((event) => {
  setHeader(event, 'X-Content-Type-Options', 'nosniff')
  setHeader(event, 'X-Frame-Options', 'DENY')
  setHeader(event, 'Referrer-Policy', 'strict-origin-when-cross-origin')
  setHeader(event, 'Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  setHeader(event, 'X-DNS-Prefetch-Control', 'off')

  if (isSecureCookie(event)) {
    setHeader(event, 'Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }

  const path = event.path || ''
  if (path.startsWith('/api/')) {
    setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, private')
    setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  }
  else if (
    path === '/admin'
    || path.startsWith('/admin/')
    || path === '/student'
    || path.startsWith('/student/')
    || path === '/pending'
    || path === '/403'
  ) {
    setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  }
})
