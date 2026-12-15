import type { ClassEnrollmentRequestDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatClassDisplayName } from '#shared/constants/content'
import { buildClassRequestKeyboard } from './telegramBot'

export async function notifyUserTelegram(
  botToken: unknown,
  telegramId: number | string | null | undefined,
  text: string,
  replyMarkup?: Record<string, unknown>,
) {
  const token = String(botToken ?? '').trim()
  if (!token || !telegramId)
    return

  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: telegramId,
      text,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }),
  }).catch(() => {})
}

export async function notifyStudentDecision(
  botToken: unknown,
  supabase: SupabaseClient,
  appUserId: string,
  message: string,
) {
  const token = String(botToken ?? '').trim()
  if (!token || !appUserId)
    return

  try {
    const { data: user } = await supabase
      .from('app_users')
      .select('telegram_id')
      .eq('id', appUserId)
      .maybeSingle()

    if (user?.telegram_id)
      await notifyUserTelegram(token, user.telegram_id, message)
  }
  catch {
    // Best-effort DM notification
  }
}

export async function notifyAdminsClassRequest(
  botToken: unknown,
  supabase: SupabaseClient,
  request: ClassEnrollmentRequestDTO,
) {
  const token = String(botToken ?? '').trim()
  if (!token)
    return

  try {
    const { data: admins } = await supabase
      .from('app_users')
      .select('telegram_id')
      .eq('role', 'admin')
      .eq('status', 'approved')

    if (!admins?.length)
      return

    const studentLabel = request.studentName || request.telegramName || 'Student'
    const handle = request.telegramUsername ? ` (@${request.telegramUsername})` : ''
    const classLabel = request.classInfo ? formatClassDisplayName(request.classInfo) : 'Selected Class'
    const noteLine = request.note ? `\nNote: ${request.note}` : ''
    const text
      = `📚 New Class Enrollment Application\n\n`
        + `Student: ${studentLabel}${handle}\n`
        + `Class: ${classLabel}${noteLine}\n\n`
        + `Tap below to approve & enroll or reject.`

    await Promise.allSettled(
      admins.map(admin =>
        notifyUserTelegram(token, admin.telegram_id, text, buildClassRequestKeyboard(request.id)),
      ),
    )
  }
  catch {
    // Best-effort admin notification
  }
}

export async function notifyAdminsPayWayPayment(
  botToken: unknown,
  supabase: SupabaseClient,
  info: {
    studentName: string
    month: string
    amountLabel: string
    apv?: string | null
    receiptNumber?: string | null
  },
) {
  const token = String(botToken ?? '').trim()
  if (!token)
    return

  try {
    const { data: admins } = await supabase
      .from('app_users')
      .select('telegram_id')
      .eq('role', 'admin')
      .eq('status', 'approved')

    if (!admins?.length)
      return

    const apvLine = info.apv ? `\nAPV: ${info.apv}` : ''
    const receiptLine = info.receiptNumber ? `\nReceipt: ${info.receiptNumber}` : ''
    const text
      = `💳 Tuition Paid via ABA PayWay\n\n`
        + `Student: ${info.studentName}\n`
        + `Month: ${info.month}\n`
        + `Amount: ${info.amountLabel}${apvLine}${receiptLine}`

    await Promise.allSettled(
      admins.map(admin => notifyUserTelegram(token, admin.telegram_id, text)),
    )
  }
  catch {
    // Best-effort admin notification
  }
}

export async function notifyPayWaySettlement(
  botToken: unknown,
  supabase: SupabaseClient,
  info: {
    appUserId: string
    studentName: string
    month: string
    invoiceAmount: number
    invoiceCurrency: string
    apv?: string | null
    receiptNumber?: string | null
  },
) {
  const amountLabel = info.invoiceCurrency === 'KHR'
    ? `${Math.round(info.invoiceAmount).toLocaleString()} KHR`
    : `$${info.invoiceAmount.toFixed(2)}`
  const receiptPart = info.receiptNumber ? ` (Receipt ${info.receiptNumber})` : ''
  const studentMsg = `✅ Your ABA PayWay payment of ${amountLabel} for ${info.month} is confirmed!${receiptPart}`

  await Promise.allSettled([
    notifyAdminsPayWayPayment(botToken, supabase, {
      studentName: info.studentName,
      month: info.month,
      amountLabel,
      apv: info.apv,
      receiptNumber: info.receiptNumber,
    }),
    notifyStudentDecision(botToken, supabase, info.appUserId, studentMsg),
  ])
}
