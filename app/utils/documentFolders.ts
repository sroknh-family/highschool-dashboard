import type { DocumentFolderDTO } from '#shared/types/domain'

/**
 * Build a map of folderId -> "Parent / Child / Leaf" display paths
 * with cycle protection.
 */
export function buildFolderPathMap(folders: ReadonlyArray<DocumentFolderDTO>): Map<string, string> {
  const byId = new Map<string, DocumentFolderDTO>()
  for (const f of folders) {
    byId.set(f.id, f)
  }

  const paths = new Map<string, string>()
  for (const folder of folders) {
    const parts: string[] = []
    const visited = new Set<string>()
    let cursor: DocumentFolderDTO | undefined = folder
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id)
      parts.unshift(cursor.name)
      cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined
    }
    paths.set(folder.id, parts.join(' / '))
  }
  return paths
}

/**
 * Walk upward from `folderId` to build an ordered breadcrumb trail from root to current folder.
 */
export function getFolderBreadcrumb(
  folders: ReadonlyArray<DocumentFolderDTO>,
  folderId: string | null,
): DocumentFolderDTO[] {
  if (!folderId)
    return []

  const byId = new Map<string, DocumentFolderDTO>()
  for (const f of folders) {
    byId.set(f.id, f)
  }

  const trail: DocumentFolderDTO[] = []
  const visited = new Set<string>()
  let cursor = byId.get(folderId)
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id)
    trail.unshift(cursor)
    cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined
  }
  return trail
}

/**
 * Collect `rootId` and all descendant folder IDs (used to prevent self-nesting in edit dialogs).
 */
export function getDescendantFolderIds(
  folders: ReadonlyArray<DocumentFolderDTO>,
  rootId: string,
): Set<string> {
  const childrenMap = new Map<string, string[]>()
  for (const f of folders) {
    if (f.parent_id) {
      const list = childrenMap.get(f.parent_id) ?? []
      list.push(f.id)
      childrenMap.set(f.parent_id, list)
    }
  }

  const result = new Set<string>([rootId])
  const queue = [...(childrenMap.get(rootId) ?? [])]
  while (queue.length > 0) {
    const next = queue.shift()!
    if (result.has(next))
      continue
    result.add(next)
    for (const child of childrenMap.get(next) ?? []) {
      queue.push(child)
    }
  }
  return result
}
