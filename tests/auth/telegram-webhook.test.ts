import { describe, expect, it } from 'vitest'
import {
  buildClassRequestKeyboard,
  buildPendingApprovalKeyboard,
  constantTimeEqual,
  isAdminLoginCodeCommand,
  parseApprovalCallbackData,
  parseClassRequestCallbackData,
} from '../../server/utils/telegramBot'

describe('telegram bot webhook helpers', () => {
  it('compares webhook secret tokens in constant time', () => {
    expect(constantTimeEqual('abc-123', 'abc-123')).toBe(true)
    expect(constantTimeEqual('abc-123', 'abc-124')).toBe(false)
    expect(constantTimeEqual('abc-123', 'abc-1234')).toBe(false)
  })

  it('parses valid approval callback_data payloads', () => {
    const id = '11111111-2222-3333-4444-555555555555'
    expect(parseApprovalCallbackData(`approve_student:${id}`)).toEqual({
      action: 'approve_student',
      userId: id,
    })
    expect(parseApprovalCallbackData(`approve_admin:${id}`)).toEqual({
      action: 'approve_admin',
      userId: id,
    })
    expect(parseApprovalCallbackData(`reject:${id}`)).toEqual({
      action: 'reject',
      userId: id,
    })
  })

  it('rejects malformed or invalid callback_data', () => {
    expect(parseApprovalCallbackData('unknown:11111111-2222-3333-4444-555555555555')).toBeNull()
    expect(parseApprovalCallbackData('approve_student:not-a-uuid')).toBeNull()
    expect(parseApprovalCallbackData('approve_student')).toBeNull()
  })

  it('builds inline keyboard buttons within Telegram 64-byte callback_data limit', () => {
    const id = '11111111-2222-3333-4444-555555555555'
    const markup = buildPendingApprovalKeyboard(id)
    const buttons = markup.inline_keyboard.flat()
    expect(buttons).toHaveLength(3)
    for (const btn of buttons) {
      expect(new TextEncoder().encode(btn.callback_data).byteLength).toBeLessThanOrEqual(64)
    }
  })

  it('parses class enrollment callback_data and builds inline keyboard within 64-byte limit', () => {
    const reqId = '11111111-2222-3333-4444-555555555555'
    expect(parseClassRequestCallbackData(`approve_class_req:${reqId}`)).toEqual({
      action: 'approve_class_req',
      requestId: reqId,
    })
    expect(parseClassRequestCallbackData(`reject_class_req:${reqId}`)).toEqual({
      action: 'reject_class_req',
      requestId: reqId,
    })
    expect(parseClassRequestCallbackData(`other:${reqId}`)).toBeNull()
    expect(parseClassRequestCallbackData('approve_class_req:bad-id')).toBeNull()

    const markup = buildClassRequestKeyboard(reqId)
    const buttons = markup.inline_keyboard.flat()
    expect(buttons).toHaveLength(2)
    for (const btn of buttons) {
      expect(new TextEncoder().encode(btn.callback_data).byteLength).toBeLessThanOrEqual(64)
    }
  })

  it('recognizes /app, /login, and /code admin login commands', () => {
    expect(isAdminLoginCodeCommand('/app')).toBe(true)
    expect(isAdminLoginCodeCommand('/login')).toBe(true)
    expect(isAdminLoginCodeCommand('/code')).toBe(true)
    expect(isAdminLoginCodeCommand('  /Code@highschools_bot  ')).toBe(true)
    expect(isAdminLoginCodeCommand('/start')).toBe(false)
    expect(isAdminLoginCodeCommand('hello /code')).toBe(false)
  })
})
