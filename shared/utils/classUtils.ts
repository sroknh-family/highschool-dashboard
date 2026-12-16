export function getSubjectDotClass(subject: string | null | undefined): string {
  const normalized = String(subject || '').trim().toLowerCase()
  if (normalized === 'chemistry')
    return 'bg-sky-500'
  if (normalized.startsWith('math'))
    return 'bg-violet-500'
  return 'bg-primary'
}

export function normalizeClassCurrency(currency: string | null | undefined): string {
  const raw = String(currency || '').trim().toUpperCase()
  if (!raw)
    return 'USD'
  if (raw === 'KHR' || raw === 'RIEL' || raw === 'REIL' || raw === '៛')
    return 'KHR'
  return raw
}

export function defaultPriceForCurrency(currency: string): string {
  return normalizeClassCurrency(currency) === 'KHR' ? '60000' : '15'
}

export function getGradeSortOrder(grade: string | null | undefined): number {
  const match = /\b(\d{1,2})\b/.exec(String(grade || ''))
  if (!match?.[1])
    return 999
  const num = Number(match[1])
  return Number.isFinite(num) ? num : 999
}

export interface SortableClassItem {
  active: boolean
  grade: string | null
  subject: string
  group_name: string | null
  created_at: string
}

export function sortClassesForDisplay<T extends SortableClassItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.active !== b.active)
      return a.active ? -1 : 1

    const gradeDiff = getGradeSortOrder(a.grade) - getGradeSortOrder(b.grade)
    if (gradeDiff !== 0)
      return gradeDiff

    const subjectDiff = a.subject.localeCompare(b.subject)
    if (subjectDiff !== 0)
      return subjectDiff

    const aGroup = (a.group_name || '').trim()
    const bGroup = (b.group_name || '').trim()
    if (aGroup && !bGroup)
      return -1
    if (!aGroup && bGroup)
      return 1
    if (aGroup && bGroup) {
      const groupDiff = aGroup.localeCompare(bGroup)
      if (groupDiff !== 0)
        return groupDiff
    }

    return b.created_at.localeCompare(a.created_at)
  })
}

export function buildDuplicateGroupName(groupName: string | null | undefined): string {
  const trimmed = String(groupName || '').trim()
  if (!trimmed)
    return ''
  const base = trimmed.replace(/\s*\(Copy\)$/i, '').trim() || trimmed
  const suffix = ' (Copy)'
  const maxBaseLen = 120 - suffix.length
  return `${base.slice(0, maxBaseLen).trimEnd()}${suffix}`
}

export interface ClassGradeGroup<T> {
  key: string
  label: string
  isArchivedGroup: boolean
  items: T[]
}

export function groupClassesByGrade<T extends SortableClassItem>(items: readonly T[]): ClassGradeGroup<T>[] {
  if (items.length === 0)
    return []

  const sorted = sortClassesForDisplay(items)
  const activeGroups = new Map<string, T[]>()
  const archivedItems: T[] = []

  for (const item of sorted) {
    if (!item.active) {
      archivedItems.push(item)
      continue
    }
    const key = (item.grade || '').trim() || 'Other'
    const bucket = activeGroups.get(key)
    if (bucket)
      bucket.push(item)
    else
      activeGroups.set(key, [item])
  }

  const groups: ClassGradeGroup<T>[] = []
  for (const [key, groupItems] of activeGroups.entries()) {
    groups.push({
      key,
      label: key === 'Other' ? 'Ungraded Classes' : key,
      isArchivedGroup: false,
      items: groupItems,
    })
  }

  if (archivedItems.length > 0) {
    groups.push({
      key: '__archived__',
      label: 'Archived Classes',
      isArchivedGroup: true,
      items: archivedItems,
    })
  }

  return groups
}
