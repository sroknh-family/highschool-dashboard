export interface BackupVerificationResult {
  valid: boolean
  version: number
  exportedAt: string | null
  totalRows: number
  tableCounts: Record<string, number>
  checksumMatch: boolean | null
  errors: string[]
}

const encoder = new TextEncoder()

function sortValueForCanonicalJson(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map(sortValueForCanonicalJson)

  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(obj).sort()) {
      const entry = obj[key]
      if (entry !== undefined)
        sorted[key] = sortValueForCanonicalJson(entry)
    }
    return sorted
  }

  return value
}

/**
 * Deterministic JSON serialization with sorted object keys so SHA-256 checksums
 * match identically across Workers, browsers, and test runners.
 */
export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(sortValueForCanonicalJson(value))
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

/** Compute SHA-256 digest of the normalized `tables` dictionary using Web Crypto. */
export async function computeBackupChecksum(tables: Record<string, unknown[]>): Promise<string> {
  const canonical = canonicalJsonStringify(tables)
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(canonical))
  return toHex(digest)
}

/** Validate a parsed backup JSON payload and verify its SHA-256 checksum if present. */
export async function verifyBackupPayload(raw: unknown): Promise<BackupVerificationResult> {
  const errors: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      version: 0,
      exportedAt: null,
      totalRows: 0,
      tableCounts: {},
      checksumMatch: null,
      errors: ['Backup file is not a valid JSON object.'],
    }
  }

  const obj = raw as Record<string, unknown>
  const version = typeof obj.version === 'number' && Number.isFinite(obj.version) ? obj.version : 0
  const exportedAt = typeof obj.exportedAt === 'string' && obj.exportedAt.trim() ? obj.exportedAt : null

  if (!obj.tables || typeof obj.tables !== 'object' || Array.isArray(obj.tables)) {
    errors.push('Missing "tables" object in backup file.')
    return {
      valid: false,
      version,
      exportedAt,
      totalRows: 0,
      tableCounts: {},
      checksumMatch: null,
      errors,
    }
  }

  const rawTables = obj.tables as Record<string, unknown>
  const normalizedTables: Record<string, unknown[]> = {}
  const tableCounts: Record<string, number> = {}
  let totalRows = 0

  for (const [tableName, rows] of Object.entries(rawTables)) {
    if (!Array.isArray(rows)) {
      errors.push(`Table "${tableName}" is not an array.`)
      continue
    }
    normalizedTables[tableName] = rows
    tableCounts[tableName] = rows.length
    totalRows += rows.length
  }

  let checksumMatch: boolean | null = null
  const manifest = obj.manifest && typeof obj.manifest === 'object' && !Array.isArray(obj.manifest)
    ? (obj.manifest as Record<string, unknown>)
    : null
  const expectedSha = manifest && typeof manifest.sha256 === 'string' && manifest.sha256.trim()
    ? manifest.sha256.trim().toLowerCase()
    : null

  if (expectedSha) {
    try {
      const actualSha = await computeBackupChecksum(normalizedTables)
      checksumMatch = actualSha === expectedSha
      if (!checksumMatch) {
        errors.push('Checksum mismatch: backup data appears modified or corrupted.')
      }
    }
    catch {
      checksumMatch = false
      errors.push('Unable to compute SHA-256 verification checksum in this browser.')
    }
  }

  return {
    valid: errors.length === 0 && Object.keys(normalizedTables).length > 0,
    version,
    exportedAt,
    totalRows,
    tableCounts,
    checksumMatch,
    errors,
  }
}
