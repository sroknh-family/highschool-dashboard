import type { SupabaseClient } from '@supabase/supabase-js'
import { verifyBackupPayload } from '#shared/utils/backupIntegrity'
import { describe, expect, it, vi } from 'vitest'
import { deleteDocument } from '../../server/services/documents.service'
import { getSystemHealth } from '../../server/services/health.service'
import { deletePayment } from '../../server/services/payments.service'
import { exportFullBackup } from '../../server/services/settings.service'

vi.mock('h3', () => ({
  createError: (input: { statusCode?: number, message?: string }) => {
    const err = new Error(input.message || 'Error') as Error & { statusCode?: number }
    err.statusCode = input.statusCode ?? 500
    return err
  },
}))

function createSafetySupabase(opts: {
  seed?: Record<string, Array<Record<string, any>>>
  failDocumentDbDelete?: boolean
  missingTables?: string[]
  storageError?: string
} = {}) {
  const tables: Record<string, Array<Record<string, any>>> = {
    app_users: opts.seed?.app_users ?? [],
    classes: opts.seed?.classes ?? [],
    students: opts.seed?.students ?? [],
    student_classes: opts.seed?.student_classes ?? [],
    payments: opts.seed?.payments ?? [],
    receipts: opts.seed?.receipts ?? [],
    payway_transactions: opts.seed?.payway_transactions ?? [],
    document_folders: opts.seed?.document_folders ?? [],
    documents: opts.seed?.documents ?? [],
    announcements: opts.seed?.announcements ?? [],
    class_schedule: opts.seed?.class_schedule ?? [],
    class_enrollment_requests: opts.seed?.class_enrollment_requests ?? [],
    school_settings: opts.seed?.school_settings ?? [{ id: 'default', school_name: 'School', academic_year: '2026-2027' }],
    attendance: opts.seed?.attendance ?? [],
  }
  const missingSet = new Set(opts.missingTables ?? [])
  const removedStoragePaths: string[] = []

  class Query implements PromiseLike<{ data: any, count: number | null, error: any }> {
    private op: 'select' | 'upsert' | 'delete' = 'select'
    private payload: any = null
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private rangeBounds: [number, number] | null = null
    private limitCount: number | null = null
    private headOnly = false
    private singleMode = false

    constructor(private table: string) {}

    select(_cols?: string, selectOpts?: { count?: 'exact', head?: boolean }) {
      this.headOnly = Boolean(selectOpts?.head)
      return this
    }

    upsert(row: Record<string, any>) {
      this.op = 'upsert'
      this.payload = row
      return this
    }

    delete() {
      this.op = 'delete'
      return this
    }

    eq(col: string, val: unknown) {
      this.filters.push(r => r[col] === val)
      return this
    }

    in(col: string, vals: unknown[]) {
      const set = new Set(vals)
      this.filters.push(r => set.has(r[col]))
      return this
    }

    order() {
      return this
    }

    range(from: number, to: number) {
      this.rangeBounds = [from, to]
      return this
    }

    limit(n: number) {
      this.limitCount = n
      return this
    }

    maybeSingle() {
      this.singleMode = true
      return this.execute()
    }

    then<T1 = any, T2 = never>(
      onf?: ((v: any) => T1 | PromiseLike<T1>) | null,
      onr?: ((e: any) => T2 | PromiseLike<T2>) | null,
    ): Promise<T1 | T2> {
      return this.execute().then(onf, onr)
    }

    private async execute() {
      if (missingSet.has(this.table)) {
        return { data: null, count: null, error: { code: '42P01', message: `relation "public.${this.table}" does not exist` } }
      }

      const rows = tables[this.table] ?? []
      if (this.op === 'upsert') {
        const idx = rows.findIndex(r => r.id === this.payload.id)
        if (idx >= 0)
          rows[idx] = { ...rows[idx], ...this.payload }
        else
          rows.push({ ...this.payload })
        return { data: [this.payload], count: 1, error: null }
      }

      if (this.op === 'delete') {
        if (this.table === 'documents' && opts.failDocumentDbDelete) {
          return { data: null, count: null, error: { code: '23503', message: 'simulated db constraint error' } }
        }
        const kept = rows.filter(r => !this.filters.every(fn => fn(r)))
        tables[this.table] = kept
        return { data: [], count: rows.length - kept.length, error: null }
      }

      const matched = rows.filter(r => this.filters.every(fn => fn(r)))
      if (this.headOnly)
        return { data: null, count: matched.length, error: null }
      if (this.singleMode)
        return { data: matched[0] ?? null, count: matched.length, error: null }
      if (this.rangeBounds) {
        const [from, to] = this.rangeBounds
        return { data: matched.slice(from, to + 1), count: matched.length, error: null }
      }
      if (this.limitCount !== null)
        return { data: matched.slice(0, this.limitCount), count: matched.length, error: null }
      return { data: matched, count: matched.length, error: null }
    }
  }

  return {
    tables,
    removedStoragePaths,
    client: {
      from: (table: string) => new Query(table),
      storage: {
        from: () => ({
          list: async () => opts.storageError
            ? { data: null, error: { message: opts.storageError } }
            : { data: [], error: null },
          remove: async (paths: string[]) => {
            removedStoragePaths.push(...paths)
            return { data: [], error: null }
          },
        }),
      },
    } as unknown as SupabaseClient,
  }
}

describe('data safety, backup pagination, and system health diagnostics', () => {
  it('paginates backups beyond 1000 rows without silent truncation and includes verified SHA-256 manifest', async () => {
    const manyStudents = Array.from({ length: 1250 }, (_, i) => ({
      id: `stu-${String(i).padStart(4, '0')}`,
      full_name: `Student ${i}`,
      active: true,
    }))

    const { client } = createSafetySupabase({
      seed: {
        students: manyStudents,
        payments: [{ id: 'pay-1', amount: 20, status: 'paid' }],
      },
    })

    const backup = await exportFullBackup(client)
    expect(backup.version).toBe(2)
    expect(backup.tables.students).toHaveLength(1250)
    expect(backup.manifest.tableCounts.students).toBe(1250)
    expect(backup.manifest.totalRows).toBeGreaterThanOrEqual(1252)

    const verified = await verifyBackupPayload(backup)
    expect(verified.valid).toBe(true)
    expect(verified.checksumMatch).toBe(true)
    expect(verified.tableCounts.students).toBe(1250)
  })

  it('deletes document DB row before touching storage and requires force flag for PayWay-verified payments', async () => {
    const docId = 'doc-1'
    const payId = 'pay-pw-1'

    const failScenario = createSafetySupabase({
      failDocumentDbDelete: true,
      seed: {
        documents: [{ id: docId, storage_path: 'folder/important.pdf' }],
      },
    })

    await expect(deleteDocument(failScenario.client, docId)).rejects.toMatchObject({ statusCode: 500 })
    expect(failScenario.removedStoragePaths).toHaveLength(0)

    const okScenario = createSafetySupabase({
      seed: {
        documents: [{ id: docId, storage_path: 'folder/important.pdf' }],
        payments: [{ id: payId, student_id: 'stu-1', status: 'paid' }],
        payway_transactions: [{ id: 'pw-1', tran_id: 'TX123', payment_id: payId, status: 'approved' }],
      },
    })

    await expect(deleteDocument(okScenario.client, docId)).resolves.toEqual({ ok: true })
    expect(okScenario.removedStoragePaths).toEqual(['folder/important.pdf'])

    await expect(deletePayment(okScenario.client, payId)).rejects.toMatchObject({ statusCode: 409 })
    expect(okScenario.tables.payments).toHaveLength(1)

    await expect(deletePayment(okScenario.client, payId, { force: true })).resolves.toEqual({ ok: true })
    expect(okScenario.tables.payments).toHaveLength(0)
  })

  it('reports system health, missing migrations, stuck PayWay alerts, and never leaks secrets', async () => {
    const staleDate = new Date(Date.now() - 45 * 60 * 1000).toISOString()
    const { client } = createSafetySupabase({
      missingTables: ['payway_transactions'],
      seed: {
        students: [
          { id: 'stu-unassigned', full_name: 'No Class', active: true, class_id: null },
        ],
        school_settings: [
          { id: 'default', school_name: 'School', last_backup_at: new Date().toISOString() },
        ],
      },
    })

    const fakeToken = 'SECRET_BOT_TOKEN_SHOULD_NOT_LEAK'
    const fakeKey = 'SECRET_PAYWAY_KEY_SHOULD_NOT_LEAK'
    const health = await getSystemHealth(client, {
      telegramBotToken: fakeToken,
      abaPaywayMerchantId: 'testmerchant',
      abaPaywayApiKey: fakeKey,
      abaPaywayApiUrl: 'https://checkout-sandbox.payway.com.kh/api/payment-gateway/v1/payments/purchase',
      appUrl: 'https://highschool.dashboard.sroknh.com',
    })

    expect(health.overallStatus).toBe('warning')
    expect(health.missingMigrations).toContain('0014_payway_transactions.sql')
    expect(health.integrations).toEqual({
      telegramBotConfigured: true,
      paywayConfigured: true,
      paywayMode: 'sandbox',
      appUrl: 'https://highschool.dashboard.sroknh.com',
    })
    expect(health.integrity.unassignedActiveStudents).toBe(1)

    const serialized = JSON.stringify(health)
    expect(serialized).not.toContain(fakeToken)
    expect(serialized).not.toContain(fakeKey)

    const { client: healthyPwClient } = createSafetySupabase({
      seed: {
        payway_transactions: [
          { tran_id: 'STUCK-01', status: 'approved', settled_at: null, created_at: staleDate, expires_at: staleDate },
        ],
      },
    })
    const healthWithStuck = await getSystemHealth(healthyPwClient, {})
    expect(healthWithStuck.integrity.stuckPayWayTransactions).toHaveLength(1)
    expect(healthWithStuck.integrity.stuckPayWayTransactions[0]?.tranId).toBe('STUCK-01')
  })
})
