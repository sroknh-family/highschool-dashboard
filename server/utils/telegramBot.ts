/**
 * server/utils/telegramBot.ts
 *
 * Workers-compatible helpers for Telegram bot inline approval buttons
 * and webhook secret verification.
 */

export type ApprovalAction = 'approve_student' | 'approve_admin' | 'reject'
export type ClassRequestApprovalAction = 'approve_class_req' | 'reject_class_req'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ADMIN_LOGIN_CODE_CMD_RE = /^\/(?:app|login|code)(?:@\w+)?\b/i

/** Check whether an incoming Telegram message invokes an admin mobile login code command. */
export function isAdminLoginCodeCommand(text: string): boolean {
  return ADMIN_LOGIN_CODE_CMD_RE.test(String(text || '').trim())
}

/**
 * Constant-time string comparison using Web-standard TextEncoder (no Node crypto).
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const bytesA = encoder.encode(a)
  const bytesB = encoder.encode(b)
  if (bytesA.length !== bytesB.length) {
    return false
  }
  let diff = 0
  for (let i = 0; i < bytesA.length; i++) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0)
  }
  return diff === 0
}

/**
 * Parse and validate callback_data from Telegram inline keyboard buttons.
 * Format: "<action>:<uuid>" (always <= 64 bytes for Telegram Bot API).
 */
export function parseApprovalCallbackData(
  data: string,
): { action: ApprovalAction, userId: string } | null {
  const parts = String(data || '').split(':')
  if (parts.length !== 2)
    return null

  const [action, userId] = parts
  if (action !== 'approve_student' && action !== 'approve_admin' && action !== 'reject') {
    return null
  }
  if (!userId || !UUID_RE.test(userId)) {
    return null
  }
  return { action, userId }
}

/**
 * Build Telegram inline_keyboard reply_markup for a pending user notification.
 */
export function buildPendingApprovalKeyboard(userId: string) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Approve Student', callback_data: `approve_student:${userId}` },
        { text: '👑 Approve Admin', callback_data: `approve_admin:${userId}` },
      ],
      [
        { text: '❌ Reject', callback_data: `reject:${userId}` },
      ],
    ],
  }
}

export function parseClassRequestCallbackData(
  data: string,
): { action: ClassRequestApprovalAction, requestId: string } | null {
  const parts = String(data || '').split(':')
  if (parts.length !== 2)
    return null

  const [action, requestId] = parts
  if (action !== 'approve_class_req' && action !== 'reject_class_req')
    return null

  if (!requestId || !UUID_RE.test(requestId))
    return null

  return { action, requestId }
}

export function buildClassRequestKeyboard(requestId: string) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Approve & Enroll', callback_data: `approve_class_req:${requestId}` },
        { text: '❌ Reject', callback_data: `reject_class_req:${requestId}` },
      ],
    ],
  }
}
