import {
  buildDuplicateGroupName,
  defaultPriceForCurrency,
  getGradeSortOrder,
  groupClassesByGrade,
  normalizeClassCurrency,
  sortClassesForDisplay,
} from '#shared/utils/classUtils'
import { describe, expect, it } from 'vitest'

describe('class utilities', () => {
  it('normalizes legacy and standard currency codes cleanly', () => {
    expect(normalizeClassCurrency('REIL')).toBe('KHR')
    expect(normalizeClassCurrency('riel')).toBe('KHR')
    expect(normalizeClassCurrency('៛')).toBe('KHR')
    expect(normalizeClassCurrency('khr')).toBe('KHR')
    expect(normalizeClassCurrency('usd')).toBe('USD')
    expect(normalizeClassCurrency('')).toBe('USD')
    expect(normalizeClassCurrency(null)).toBe('USD')
    expect(normalizeClassCurrency('eur')).toBe('EUR')
  })

  it('picks sensible default price per currency', () => {
    expect(defaultPriceForCurrency('USD')).toBe('15')
    expect(defaultPriceForCurrency('KHR')).toBe('60000')
    expect(defaultPriceForCurrency('REIL')).toBe('60000')
  })

  it('extracts numeric grade sort order and puts ungraded last', () => {
    expect(getGradeSortOrder('Grade 7')).toBe(7)
    expect(getGradeSortOrder('Grade 12')).toBe(12)
    expect(getGradeSortOrder(null)).toBe(999)
    expect(getGradeSortOrder('')).toBe(999)
  })

  it('sorts classes active-first, numerically by grade, then subject and group without mutating input', () => {
    const input = [
      { id: '1', active: false, grade: 'Grade 7', subject: 'Chemistry', group_name: null, created_at: '2026-01-05' },
      { id: '2', active: true, grade: 'Grade 12', subject: 'Mathematic', group_name: 'Morning', created_at: '2026-01-01' },
      { id: '3', active: true, grade: null, subject: 'Chemistry', group_name: null, created_at: '2026-01-06' },
      { id: '4', active: true, grade: 'Grade 9', subject: 'Mathematic', group_name: null, created_at: '2026-01-02' },
      { id: '5', active: true, grade: 'Grade 9', subject: 'Chemistry', group_name: 'Group B', created_at: '2026-01-03' },
      { id: '6', active: true, grade: 'Grade 9', subject: 'Chemistry', group_name: 'Group A', created_at: '2026-01-04' },
    ]

    const sorted = sortClassesForDisplay(input)
    expect(sorted.map(c => c.id)).toEqual(['6', '5', '4', '2', '3', '1'])
    expect(input.map(c => c.id)).toEqual(['1', '2', '3', '4', '5', '6'])
  })

  it('builds duplicate group names cleanly within 120 characters', () => {
    expect(buildDuplicateGroupName('')).toBe('')
    expect(buildDuplicateGroupName(null)).toBe('')
    expect(buildDuplicateGroupName('Morning Group')).toBe('Morning Group (Copy)')
    expect(buildDuplicateGroupName('Morning Group (Copy)')).toBe('Morning Group (Copy)')

    const longName = 'A'.repeat(120)
    const duplicatedLong = buildDuplicateGroupName(longName)
    expect(duplicatedLong.length).toBeLessThanOrEqual(120)
    expect(duplicatedLong.endsWith(' (Copy)')).toBe(true)
  })

  it('groups classes by grade numerically with archived classes last', () => {
    expect(groupClassesByGrade([])).toEqual([])

    const input = [
      { id: '1', active: false, grade: 'Grade 9', subject: 'Chemistry', group_name: null, created_at: '2026-01-01' },
      { id: '2', active: true, grade: 'Grade 12', subject: 'Mathematic', group_name: 'Evening', created_at: '2026-01-02' },
      { id: '3', active: true, grade: null, subject: 'Chemistry', group_name: null, created_at: '2026-01-03' },
      { id: '4', active: true, grade: 'Grade 8', subject: 'Chemistry', group_name: 'Morning', created_at: '2026-01-04' },
      { id: '5', active: true, grade: 'Grade 8', subject: 'Mathematic', group_name: null, created_at: '2026-01-05' },
    ]

    const grouped = groupClassesByGrade(input)
    expect(grouped.map(g => ({
      key: g.key,
      label: g.label,
      isArchivedGroup: g.isArchivedGroup,
      ids: g.items.map(i => i.id),
    }))).toEqual([
      { key: 'Grade 8', label: 'Grade 8', isArchivedGroup: false, ids: ['4', '5'] },
      { key: 'Grade 12', label: 'Grade 12', isArchivedGroup: false, ids: ['2'] },
      { key: 'Other', label: 'Ungraded Classes', isArchivedGroup: false, ids: ['3'] },
      { key: '__archived__', label: 'Archived Classes', isArchivedGroup: true, ids: ['1'] },
    ])
  })
})
