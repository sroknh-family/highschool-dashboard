const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
}

/**
 * Resolve a safe download filename with a matching file extension so mobile
 * browsers save PDFs/documents cleanly even if the title omitted the extension.
 */
export function resolveDownloadFilename(
  title: string,
  storagePath: string,
  mimeType?: string | null,
): string {
  let clean = ''
  for (const ch of String(title || '').trim()) {
    const code = ch.charCodeAt(0)
    if (code >= 32 && ch !== '/' && ch !== '\\' && ch !== '"') {
      clean += ch
    }
  }
  clean = clean.trim().replace(/\s+/g, ' ').slice(0, 120)

  const pathDot = storagePath.lastIndexOf('.')
  const pathExt = pathDot > 0 ? storagePath.slice(pathDot).toLowerCase() : ''
  const cleanPathExt = /^\.[a-z0-9]{1,8}$/.test(pathExt) ? pathExt : ''
  const mimeExt = MIME_TO_EXT[String(mimeType || '').toLowerCase()] || ''
  const ext = cleanPathExt || mimeExt

  const base = clean || 'document'
  if (ext && !base.toLowerCase().endsWith(ext)) {
    return `${base}${ext}`
  }
  return base
}
