/**
 * server/utils/validation.ts
 *
 * Shared Zod validation helpers for server API routes.
 */
import type { H3Event } from 'h3'
import type { ZodSchema } from 'zod'
import { createError, getRouterParam, readBody } from 'h3'
import { z } from 'zod'

export const uuidSchema = z.string().uuid('Invalid ID format')

export function parseUuidParam(event: H3Event, name = 'id'): string {
  const raw = getRouterParam(event, name)
  const parsed = uuidSchema.safeParse(raw)
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      message: parsed.error.issues[0]?.message || 'Invalid ID',
    })
  }
  return parsed.data
}

export async function parseBody<T>(event: H3Event, schema: ZodSchema<T>): Promise<T> {
  const raw = await readBody(event).catch(() => null)
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw createError({
      statusCode: 400,
      message: issue ? `${issue.path.join('.') || 'input'}: ${issue.message}` : 'Invalid request body',
    })
  }
  return parsed.data
}
