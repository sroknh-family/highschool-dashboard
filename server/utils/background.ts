import type { H3Event } from 'h3'

interface CloudflareWaitUntilContext {
  context?: {
    waitUntil?: (promise: Promise<unknown>) => void
  }
}

/**
 * Schedule an async side-effect (Telegram notification, Realtime broadcast)
 * via Cloudflare Workers `waitUntil` so it completes reliably after the HTTP
 * response is sent without blocking the caller or throwing unhandled rejections.
 */
export function runInBackground(event: H3Event, task: Promise<unknown>) {
  const guarded = Promise.resolve(task).catch(() => {})
  const directWaitUntil = (event as unknown as { waitUntil?: (p: Promise<unknown>) => void }).waitUntil
  const cfCtx = (event.context as { cloudflare?: CloudflareWaitUntilContext } | undefined)?.cloudflare?.context
  const waitUntil = typeof directWaitUntil === 'function'
    ? directWaitUntil.bind(event)
    : typeof cfCtx?.waitUntil === 'function'
      ? cfCtx.waitUntil.bind(cfCtx)
      : null

  if (waitUntil) {
    waitUntil(guarded)
  }
}
