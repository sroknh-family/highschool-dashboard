/**
 * POST /api/auth/mobile-code/exchange
 *
 * Exchanges a stateless `XXXX-XXXX` mobile login code for a signed Bearer
 * session JWT usable by the Flutter Android admin app.
 */
import { z } from 'zod'

const exchangeSchema = z.object({
  code: z.string().trim().min(8, 'Enter the 8-character login code').max(16),
})

export default defineEventHandler(async (event) => {
  enforceRateLimit(event, 'mobile-code-exchange', 10, 5 * 60 * 1000)

  const body = await parseBody(event, exchangeSchema)
  const secret = String(useRuntimeConfig(event).sessionSecret ?? '').trim()
  if (!secret) {
    throw createError({ statusCode: 500, message: 'SESSION_SECRET not configured' })
  }

  const supabase = createSupabaseAdmin(event)
  const { data: admins, error } = await supabase
    .from('app_users')
    .select('id, telegram_id, name, username, photo_url, role, status')
    .eq('role', 'admin')
    .eq('status', 'approved')

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  let matched: {
    id: string
    telegram_id: number
    name: string | null
    username: string | null
    photo_url: string | null
    role: string
    status: string
  } | null = null

  for (const candidate of admins ?? []) {
    if (await verifyMobileLoginCode(secret, candidate.id, body.code)) {
      matched = candidate
      break
    }
  }

  if (!matched) {
    throw createError({ statusCode: 401, message: 'Invalid or expired login code' })
  }

  await supabase
    .from('app_users')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', matched.id)

  const token = await signSessionToken(
    event,
    {
      userId: matched.id,
      role: matched.role,
      status: matched.status,
      tgId: matched.telegram_id,
    },
    '30d',
  )

  return {
    token,
    user: {
      id: matched.id,
      name: matched.name,
      username: matched.username,
      photoUrl: matched.photo_url,
      role: matched.role,
      status: matched.status,
    },
  }
})
