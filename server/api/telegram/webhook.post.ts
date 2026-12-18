import { formatClassDisplayName } from '#shared/constants/content'
import { updateApproval } from '../../services/approvals.service'
import { reviewClassEnrollmentRequest } from '../../services/classRequests.service'

/**
 * POST /api/telegram/webhook
 *
 * Handles:
 * 1. `/app`, `/login`, and `/code` bot commands to issue one-time Android Admin login codes.
 * 2. `callback_query` button presses for pending user approvals.
 *
 * Verifies the `X-Telegram-Bot-Api-Secret-Token` header and ensures ONLY
 * approved admins can request codes or approve/reject users.
 */
interface TelegramUpdate {
  message?: {
    chat?: { id?: number, type?: string }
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

  // Handle `/app`, `/login`, or `/code` command for approved admins
  const incomingText = update?.message?.text?.trim() || ''
  if (isAdminLoginCodeCommand(incomingText) && update?.message?.from?.id && update.message.chat?.id) {
    const isPrivateChat = update.message.chat.id === update.message.from.id || update.message.chat.type === 'private'
    if (!isPrivateChat) {
      await telegramBotCall(botToken, 'sendMessage', {
        chat_id: update.message.chat.id,
        text: 'Please message me in a private chat to request an admin login code.',
      })
      return { ok: true }
    }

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

  const classParsed = parseClassRequestCallbackData(cq.data)
  if (classParsed) {
    try {
      const reviewed = await reviewClassEnrollmentRequest(supabase, adminUser.id, classParsed.requestId, {
        status: classParsed.action === 'approve_class_req' ? 'approved' : 'rejected',
      })

      publishRealtimeTopics(event, ['approvals', 'students', 'payments', 'classes', 'documents', 'announcements'], {
        targetUserId: reviewed.app_user_id,
      })

      const classLabel = reviewed.classInfo ? formatClassDisplayName(reviewed.classInfo) : 'your requested class'
      const studentMsg = classParsed.action === 'approve_class_req'
        ? `✅ You have been enrolled in ${classLabel}. Open Class Manager to view your class materials & tuition.`
        : `❌ Your application to join ${classLabel} was not approved. You can apply to another class in the portal.`
      runInBackground(event, notifyStudentDecision(botToken, supabase, reviewed.app_user_id, studentMsg))

      const label = classParsed.action === 'approve_class_req' ? 'Approved & Enrolled' : 'Application Rejected'
      await telegramBotCall(botToken, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: label,
      })

      if (cq.message?.chat?.id && cq.message?.message_id) {
        const stuName = reviewed.studentName || reviewed.telegramName || 'Student'
        const byName = adminUser.name || adminUser.username || 'Admin'
        await telegramBotCall(botToken, 'editMessageText', {
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          text: `${label}: ${stuName} -> ${classLabel}\nProcessed by ${byName}`,
          reply_markup: { inline_keyboard: [] },
        })
      }
    }
    catch (err: any) {
      await telegramBotCall(botToken, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: err?.message || 'Unable to process class application.',
        show_alert: true,
      })
    }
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
  const nextRole = parsed.action === 'approve_student'
    ? 'student'
    : parsed.action === 'approve_admin'
      ? 'admin'
      : undefined

  try {
    await updateApproval(supabase, adminUser.id, parsed.userId, {
      status: nextStatus,
      ...(nextRole ? { role: nextRole } : {}),
    })
  }
  catch (err: any) {
    await telegramBotCall(botToken, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: err?.message || 'User not found or update failed.',
      show_alert: true,
    })
    return { ok: true }
  }

  const { data: targetUser } = await supabase
    .from('app_users')
    .select('id, name, username, telegram_id, role, status')
    .eq('id', parsed.userId)
    .maybeSingle()

  publishRealtimeTopics(event, ['approvals', 'students', 'payments', 'classes'], {
    targetUserId: parsed.userId,
    authChanged: true,
  })

  const decisionLabel
    = parsed.action === 'approve_student'
      ? 'Approved as Student'
      : parsed.action === 'approve_admin'
        ? 'Approved as Admin'
        : 'Rejected'

  if (nextStatus === 'approved') {
    const dmText = nextRole === 'admin'
      ? '👑 Your Class Manager account has been approved as Admin.'
      : '✅ Your Class Manager account is approved! Open the portal to apply for your class.'
    runInBackground(event, notifyStudentDecision(botToken, supabase, parsed.userId, dmText))
  }
  else {
    runInBackground(event, notifyStudentDecision(botToken, supabase, parsed.userId, '❌ Your Class Manager access request was rejected by the teacher.'))
  }

  await telegramBotCall(botToken, 'answerCallbackQuery', {
    callback_query_id: cq.id,
    text: decisionLabel,
  })

  if (cq.message?.chat?.id && cq.message?.message_id && targetUser) {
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
