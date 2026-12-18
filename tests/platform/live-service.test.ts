import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { getLivePulse } from '../../server/services/live.service'
import { computeRevisionHash } from '../../server/utils/liveHash'

vi.mock('h3', () => ({
  createError: (input: { statusCode?: number, message?: string }) => {
    const err = new Error(input.message || 'Error') as Error & { statusCode?: number }
    err.statusCode = input.statusCode ?? 500
    return err
  },
}))

function createPulseMockSupabase(seed: Record<string, Array<Record<string, any>>>) {
  const tables: Record<string, Array<Record<string, any>>> = {
    announcements: seed.announcements ?? [],
    documents: seed.documents ?? [],
    document_folders: seed.document_folders ?? [],
    class_schedule: seed.class_schedule ?? [],
    classes: seed.classes ?? [],
    school_settings: seed.school_settings ?? [{ id: 'default', school_name: 'School', default_currency: 'USD', exchange_rate_khr: 4100, default_language: 'en', default_due_day: 5, academic_year: '2026-2027' }],
    students: seed.students ?? [],
    student_classes: seed.student_classes ?? [],
    class_enrollment_requests: seed.class_enrollment_requests ?? [],
    payments: seed.payments ?? [],
    receipts: seed.receipts ?? [],
    app_users: seed.app_users ?? [],
  }

  class Query implements PromiseLike<{ data: any, error: any }> {
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private singleMode = false

    constructor(private table: string) {}

    select() {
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
      const rows = (tables[this.table] ?? []).filter(r => this.filters.every(fn => fn(r)))
      if (this.singleMode)
        return { data: rows[0] ?? null, error: null }
      return { data: rows, error: null }
    }
  }

  return {
    tables,
    client: {
      from: (t: string) => new Query(t),
    } as unknown as SupabaseClient,
  }
}

describe('live revision pulse hash', () => {
  it('is deterministic for identical rows and changes on insert, edit, and delete', () => {
    const base = [
      { id: '1', full_name: 'Alice', status: 'unpaid', amount: 80 },
      { id: '2', full_name: 'Bora', status: 'paid', amount: 80 },
    ]

    const rev1 = computeRevisionHash(base)
    const rev1Again = computeRevisionHash([
      { id: '1', full_name: 'Alice', status: 'unpaid', amount: 80 },
      { id: '2', full_name: 'Bora', status: 'paid', amount: 80 },
    ])
    expect(rev1).toBe(rev1Again)

    // Field edit
    const edited = [
      { id: '1', full_name: 'Alice', status: 'partial', amount: 80 },
      { id: '2', full_name: 'Bora', status: 'paid', amount: 80 },
    ]
    expect(computeRevisionHash(edited)).not.toBe(rev1)

    // Insert
    const inserted = [
      ...base,
      { id: '3', full_name: 'Chai', status: 'unpaid', amount: 80 },
    ]
    expect(computeRevisionHash(inserted)).not.toBe(rev1)

    // Delete
    const deleted = [base[0]]
    expect(computeRevisionHash(deleted)).not.toBe(rev1)
  })

  it('scopes student live pulse to own payments, profile, and requests without cross-student leakage', async () => {
    const userA = '11111111-1111-4111-8111-111111111111'
    const userB = '22222222-2222-4222-8222-222222222222'
    const stuA = 'aaaa1111-1111-4111-8111-111111111111'
    const stuB = 'bbbb2222-2222-4222-8222-222222222222'

    const { tables, client } = createPulseMockSupabase({
      classes: [
        { id: 'cls-1', subject: 'Chemistry', active: true },
      ],
      students: [
        { id: stuA, app_user_id: userA, full_name: 'Student A', active: true },
        { id: stuB, app_user_id: userB, full_name: 'Student B', active: true },
      ],
      payments: [
        { id: 'pay-a', student_id: stuA, period: '2026-12-01', amount: 20, paid_amount: 0, status: 'unpaid' },
        { id: 'pay-b', student_id: stuB, period: '2026-12-01', amount: 20, paid_amount: 0, status: 'unpaid' },
      ],
      class_enrollment_requests: [
        { id: 'req-b', app_user_id: userB, class_id: 'cls-1', status: 'pending', updated_at: '2026-12-01T00:00:00Z' },
      ],
    })

    const pulseA1 = await getLivePulse(client, 'student', userA)
    expect(pulseA1.revisions.payments).toBeDefined()
    expect(pulseA1.revisions.students).toBeDefined()

    // Mutate Student B's payment and enrollment request -> Student A's pulse MUST NOT change
    tables.payments![1]!.status = 'paid'
    tables.payments![1]!.paid_amount = 20
    tables.class_enrollment_requests![0]!.status = 'approved'
    tables.student_classes!.push({ student_id: stuB, class_id: 'cls-1', enrolled_at: '2026-12-10T00:00:00Z' })

    const pulseA2 = await getLivePulse(client, 'student', userA)
    expect(pulseA2.revisions.payments).toBe(pulseA1.revisions.payments)
    expect(pulseA2.revisions.students).toBe(pulseA1.revisions.students)
    expect(pulseA2.revisions.classes).toBe(pulseA1.revisions.classes)

    // Mutate Student A's own payment and enrollment -> Student A's pulse DOES change
    tables.payments![0]!.status = 'paid'
    tables.payments![0]!.paid_amount = 20
    tables.student_classes!.push({ student_id: stuA, class_id: 'cls-1', enrolled_at: '2026-12-10T00:00:00Z' })

    const pulseA3 = await getLivePulse(client, 'student', userA)
    expect(pulseA3.revisions.payments).not.toBe(pulseA2.revisions.payments)
    expect(pulseA3.revisions.students).not.toBe(pulseA2.revisions.students)
  })

  it('scopes student documents and announcements revisions to their enrolled classes and grades', async () => {
    const userA = '11111111-1111-4111-8111-111111111111'
    const stuA = 'aaaa1111-1111-4111-8111-111111111111'

    const { tables, client } = createPulseMockSupabase({
      classes: [
        { id: 'cls-a', subject: 'Chemistry', grade: 'Grade 12', active: true },
        { id: 'cls-b', subject: 'Physics', grade: 'Grade 10', active: true },
      ],
      students: [
        { id: stuA, app_user_id: userA, full_name: 'Student A', class_id: 'cls-a', active: true },
      ],
      student_classes: [
        { student_id: stuA, class_id: 'cls-a', enrolled_at: '2026-12-01T00:00:00Z' },
      ],
      documents: [
        { id: 'doc-a', title: 'Chem Notes', class_id: 'cls-a', grade: 'Grade 12', is_public: false, created_at: '2026-12-01T00:00:00Z' },
      ],
      announcements: [
        { id: 'ann-a', title: 'Chem Notice', class_id: 'cls-a', target_class_ids: ['cls-a'], published: true, created_at: '2026-12-01T00:00:00Z' },
      ],
    })

    const pulse1 = await getLivePulse(client, 'student', userA)

    // Mutate Class B private doc and announcement -> Student A's pulse MUST NOT change
    tables.documents!.push({
      id: 'doc-b',
      title: 'Secret Physics Quiz',
      class_id: 'cls-b',
      grade: 'Grade 10',
      is_public: false,
      created_at: '2026-12-02T00:00:00Z',
    })
    tables.announcements!.push({
      id: 'ann-b',
      title: 'Physics Notice',
      class_id: 'cls-b',
      target_class_ids: ['cls-b'],
      published: true,
      created_at: '2026-12-02T00:00:00Z',
    })

    const pulse2 = await getLivePulse(client, 'student', userA)
    expect(pulse2.revisions.documents).toBe(pulse1.revisions.documents)
    expect(pulse2.revisions.announcements).toBe(pulse1.revisions.announcements)

    // Mutate Class A doc -> Student A's documents revision DOES change
    tables.documents!.push({
      id: 'doc-a2',
      title: 'Chem Homework',
      class_id: 'cls-a',
      grade: 'Grade 12',
      is_public: false,
      created_at: '2026-12-03T00:00:00Z',
    })

    const pulse3 = await getLivePulse(client, 'student', userA)
    expect(pulse3.revisions.documents).not.toBe(pulse2.revisions.documents)
  })
})
