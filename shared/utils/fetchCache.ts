/**
 * Only return cached payload on initial mount when we previously completed a fetch
 * for that key. Never return stale payload during explicit `refresh()` calls,
 * `watch` triggers, or Nuxt lifecycle hooks (`refresh:manual` / `refresh:hook`).
 */
export function shouldUseInstantCache(cause: string | undefined, hasRecordedFetch: boolean): boolean {
  return cause === 'initial' && hasRecordedFetch
}
