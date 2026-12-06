/**
 * Deterministic 32-bit FNV-1a revision digest over serialized row fields.
 * Framework-free so both Nitro server routes and Vitest import it cleanly.
 */
export function computeRevisionHash(rows: readonly unknown[]): string {
  const input = JSON.stringify(rows)
  let hash = 0x811C9DC5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${rows.length}-${(hash >>> 0).toString(16).padStart(8, '0')}`
}
