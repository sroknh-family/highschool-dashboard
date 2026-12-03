/**
 * POST /api/auth/mobile-code/request
 *
 * Generates a short-lived stateless login code (`XXXX-XXXX`) for an
 * already-authenticated web admin to sign into the Android companion app.
 */
export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const admin = await requireUser(event, { roles: ['admin'] })
  const secret = String(useRuntimeConfig(event).sessionSecret ?? '').trim()
  if (!secret) {
    throw createError({ statusCode: 500, message: 'SESSION_SECRET not configured' })
  }
  return generateMobileLoginCode(secret, admin.userId)
})
