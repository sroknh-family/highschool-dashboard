/**
 * POST /api/telegram/webhook
 *
 * Handles:
 * 1. `/app` and `/login` bot commands to issue one-time Android Admin login codes.
 * 2. `callback_query` button presses for pending user approvals.
 *
 * Verifies the `X-Telegram-Bot-Api-Secret-Token` header and ensures ONLY
 * approved admins can request codes or approve/reject users.
 */
interface TelegramUpdate {
  message?: {
    chat?: { id?: number }
    from?: { id?: number }
    text?: string
  }
  callback_query?: {
    id?: string
    from?: {
      id?: number
      first_name?: string
      username?: string
    }
    data?: string
    message?: {
      message_id?: number
      chat?: { id?: number }
      text?: string
    }
  }
}

async function telegramBotCall(botToken: string, method: string, body: Record<string, unknown>) {
  if (!botToken)
    return
  await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => {})
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const webhookSecret = String(config.telegramWebhookSecret ?? '').trim()
  const botToken = String(config.telegramBotToken ?? '').trim()

  if (!webhookSecret) {
    throw createError({ statusCode: 503, message: 'Telegram webhook secret not configured' })
  }

  const headerSecret = getHeader(event, 'x-telegram-bot-api-secret-token') || ''
  if (!headerSecret || !constantTimeEqual(headerSecret, webhookSecret)) {
    throw createError({ statusCode: 401, message: 'Invalid webhook secret' })
  }

  const update = await readBody<TelegramUpdate>(event).catch(() => null)
  const supabase = createSupabaseAdmin(event)

  // Handle `/app` or `/login` command for approved admins
  const incomingText = update?.message?.text?.trim() || ''
  if (/^\/(?:app|login)(?:@\w+)?\b/i.test(incomingText) && update?.message?.from?.id && update.message.chat?.id) {
    const { data: adminUser } = await supabase
      .from('app_users')
      .select('id, role, status')
      .eq('telegram_id', update.message.from.id)
      .maybeSingle()

    if (!adminUser || adminUser.role !== 'admin' || adminUser.status !== 'approved') {
      await telegramBotCall(botToken, 'sendMessage', {
        chat_id: update.message.chat.id,
        text: 'Unauthorized: only approved admins can request an Android app login code.',
      })
      return { ok: true }
    }

    const secret = String(config.sessionSecret ?? '').trim()
    if (!secret) {
      await telegramBotCall(botToken, 'sendMessage', {
        chat_id: update.message.chat.id,
        text: 'Server configuration error: SESSION_SECRET is not set.',
      })
      return { ok: true }
    }

    const { code } = await generateMobileLoginCode(secret, adminUser.id)
    await telegramBotCall(botToken, 'sendMessage', {
      chat_id: update.message.chat.id,
      parse_mode: 'Markdown',
      text: `Your Android Admin App login code (valid ~5 min):\n\n\`${code}\`\n\nTap the code to copy, then paste it into Class Admin.`,
    })
    return { ok: true }
  }

  const cq = update?.callback_query
  if (!cq?.id || !cq.from?.id || !cq.data) {
    return { ok: true }
  }

  // Verify the button presser is an approved admin in app_users
  const { data: adminUser } = await supabase
    .from('app_users')
    .select('id, name, username, role, status')
    .eq('telegram_id', cq.from.id)
    .maybeSingle()

  if (!adminUser || adminUser.role !== 'admin' || adminUser.status !== 'approved') {
    await telegramBotCall(botToken, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: 'Unauthorized: admin access required.',
      show_alert: true,
    })
    return { ok: true }
  }

  const parsed = parseApprovalCallbackData(cq.data)
  if (!parsed) {
    await telegramBotCall(botToken, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: 'Invalid approval action.',
    })
    return { ok: true }
  }

  const nextStatus = parsed.action === 'reject' ? 'rejected' : 'approved'
  const updateFields: Record<string, unknown> = { status: nextStatus }
  if (parsed.action === 'approve_student')
    updateFields.role = 'student'
  else if (parsed.action === 'approve_admin')
    updateFields.role = 'admin'

  if (nextStatus === 'approved') {
    updateFields.approved_by = adminUser.id
    updateFields.approved_at = new Date().toISOString()
  }
  else {
    updateFields.approved_by = null
    updateFields.approved_at = null
  }

  const { data: targetUser, error } = await supabase
    .from('app_users')
    .update(updateFields)
    .eq('id', parsed.userId)
    .select('id, name, username, telegram_id, role, status')
    .maybeSingle()

  if (error || !targetUser) {
    await telegramBotCall(botToken, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: 'User not found or update failed.',
      show_alert: true,
    })
    return { ok: true }
  }

  publishRealtimeTopics(event, ['approvals', 'students', 'payments'], { targetUserId: targetUser.id })

  const decisionLabel
    = parsed.action === 'approve_student'
      ? 'Approved as Student'
      : parsed.action === 'approve_admin'
        ? 'Approved as Admin'
        : 'Rejected'

  await telegramBotCall(botToken, 'answerCallbackQuery', {
    callback_query_id: cq.id,
    text: decisionLabel,
  })

  if (cq.message?.chat?.id && cq.message?.message_id) {
    const targetName = targetUser.name || targetUser.username || `ID ${targetUser.telegram_id}`
    const byName = adminUser.name || adminUser.username || 'Admin'
    await telegramBotCall(botToken, 'editMessageText', {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: `${decisionLabel}: ${targetName} (${targetUser.telegram_id})\nProcessed by ${byName}`,
      reply_markup: { inline_keyboard: [] },
    })
  }

  return { ok: true }
})
