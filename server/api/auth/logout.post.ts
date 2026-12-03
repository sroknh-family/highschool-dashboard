/**
 * POST /api/auth/logout
 * Clears the session cookie. POST so it can't be triggered by a plain link.
 */
export default defineEventHandler(async (event) => {
  checkOrigin(event)
  clearSession(event)
  return { ok: true }
})
