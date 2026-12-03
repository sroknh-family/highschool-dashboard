/**
 * server/utils/telegramBot.ts
 *
 * Workers-compatible helpers for Telegram bot inline approval buttons
 * and webhook secret verification.
 */

export type ApprovalAction = 'approve_student' | 'approve_admin' | 'reject'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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
