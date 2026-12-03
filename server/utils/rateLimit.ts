/**
 * server/utils/rateLimit.ts
 *
 * Simple Workers-compatible in-memory sliding-window rate limiter.
 * Protects login endpoints against brute-force / automated abuse per isolate.
 */
import type { H3Event } from 'h3'
import { createError, getHeader } from 'h3'

interface Bucket {
  timestamps: number[]
}

const buckets = new Map<string, Bucket>()

function getClientIp(event: H3Event): string {
  const cfIp = getHeader(event, 'cf-connecting-ip')
  if (cfIp)
    return cfIp.trim()

  const forwarded = getHeader(event, 'x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first)
      return first
  }

  return 'unknown'
}

/**
 * Enforce at most `maxRequests` within `windowMs` for the caller's IP and route prefix.
 */
export function enforceRateLimit(
  event: H3Event,
  keyPrefix: string,
  maxRequests: number,
  windowMs: number,
) {
  const now = Date.now()
  const cutoff = now - windowMs

  // Prune stale buckets occasionally to bound memory inside a Worker isolate
  if (buckets.size > 500) {
    for (const [k, b] of buckets.entries()) {
      const recent = b.timestamps.filter(ts => ts > cutoff)
      if (recent.length === 0)
        buckets.delete(k)
      else
        b.timestamps = recent
    }
  }

  const key = `${keyPrefix}:${getClientIp(event)}`
  const bucket = buckets.get(key) ?? { timestamps: [] }
  bucket.timestamps = bucket.timestamps.filter(ts => ts > cutoff)

  if (bucket.timestamps.length >= maxRequests) {
    throw createError({
      statusCode: 429,
      message: 'Too many requests. Please wait a few minutes and try again.',
    })
  }

  bucket.timestamps.push(now)
  buckets.set(key, bucket)
}
