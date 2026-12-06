import { shouldUseInstantCache } from '#shared/utils/fetchCache'
import { describe, expect, it } from 'vitest'

describe('shouldUseInstantCache', () => {
  it('returns true only for initial mount when key has a fresh recorded fetch', () => {
    expect(shouldUseInstantCache('initial', true)).toBe(true)
  })

  it('returns false when key was invalidated or never fetched', () => {
    expect(shouldUseInstantCache('initial', false)).toBe(false)
    expect(shouldUseInstantCache(undefined, true)).toBe(false)
  })

  it('always returns false for manual refresh, hook refresh, and watch triggers', () => {
    expect(shouldUseInstantCache('refresh:manual', true)).toBe(false)
    expect(shouldUseInstantCache('refresh:hook', true)).toBe(false)
    expect(shouldUseInstantCache('watch', true)).toBe(false)
  })
})
