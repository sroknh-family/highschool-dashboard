import { describe, expect, it } from 'vitest'
import { computeRevisionHash } from '../server/utils/liveHash'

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
})
