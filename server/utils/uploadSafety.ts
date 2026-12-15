import { ALLOWED_DOCUMENT_MIME_TYPES, DOCUMENT_EXTENSION_TO_MIME } from '#shared/constants/content'
import { createError } from 'h3'

const IMAGE_EXTENSION_MAP: Record<string, 'png' | 'jpg' | 'webp' | 'gif'> = {
  png: 'png',
  jpg: 'jpg',
  jpeg: 'jpg',
  webp: 'webp',
  gif: 'gif',
}

const IMAGE_MIME_TO_EXT: Record<string, 'png' | 'jpg' | 'webp' | 'gif'> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

const DOCUMENT_MIME_TO_EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
}

function extractExtension(filename: string): string {
  const base = String(filename || '').split(/[\\/]/).pop() || ''
  const dotIdx = base.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === base.length - 1)
    return ''
  return base.slice(dotIdx + 1).toLowerCase()
}

export function hasDangerousMarkupSignature(data: Uint8Array): boolean {
  if (!data || data.byteLength === 0)
    return false

  const sample = data.subarray(0, 512)
  const decoded = new TextDecoder('utf-8', { fatal: false })
    .decode(sample)
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase()

  if (!decoded)
    return false

  return (
    decoded.startsWith('<svg')
    || decoded.startsWith('<!doctype html')
    || decoded.startsWith('<html')
    || decoded.startsWith('<script')
    || decoded.includes('<svg')
    || decoded.includes('<!doctype html')
    || decoded.includes('<html')
    || decoded.includes('<script')
    || decoded.includes('<iframe')
    || decoded.includes('javascript:')
  )
}

export function resolveSafeDocumentUpload(
  filename: string,
  reportedMime: string,
  data: Uint8Array,
): { mimeType: string, safeFilename: string } {
  if (!filename || filename.includes('\0')) {
    throw createError({ statusCode: 400, message: 'Invalid filename.' })
  }

  const ext = extractExtension(filename)
  const normalizedReported = String(reportedMime || '').trim().toLowerCase()

  let resolvedExt = ''
  let resolvedMime = ''

  if (ext) {
    const mapped = DOCUMENT_EXTENSION_TO_MIME[ext]
    if (!mapped) {
      throw createError({
        statusCode: 400,
        message: 'Unsupported file type. Allowed: PDF, images, Word, Excel, PowerPoint, TXT, CSV.',
      })
    }
    resolvedExt = ext
    resolvedMime = mapped
  }
  else {
    if (!ALLOWED_DOCUMENT_MIME_TYPES.has(normalizedReported)) {
      throw createError({
        statusCode: 400,
        message: 'Unsupported file type. Allowed: PDF, images, Word, Excel, PowerPoint, TXT, CSV.',
      })
    }
    resolvedExt = DOCUMENT_MIME_TO_EXTENSION[normalizedReported] || ''
    resolvedMime = resolvedExt ? (DOCUMENT_EXTENSION_TO_MIME[resolvedExt] || normalizedReported) : normalizedReported
  }

  if (resolvedExt !== 'txt' && resolvedExt !== 'csv' && hasDangerousMarkupSignature(data)) {
    throw createError({
      statusCode: 400,
      message: 'File content is not allowed for this file type.',
    })
  }

  let safeFilename = filename.replace(/[^\w.-]/g, '_').slice(0, 120)
  if (!ext && resolvedExt) {
    safeFilename = `${safeFilename}.${resolvedExt}`.slice(0, 120)
  }

  return {
    mimeType: resolvedMime,
    safeFilename,
  }
}

export function resolveSafeImageUpload(
  filename: string,
  reportedMime: string,
  data: Uint8Array,
): { ext: 'png' | 'jpg' | 'webp' | 'gif', contentType: string } {
  if (!filename || filename.includes('\0')) {
    throw createError({ statusCode: 400, message: 'Invalid image filename.' })
  }

  const rawExt = extractExtension(filename)
  const normalizedReported = String(reportedMime || '').trim().toLowerCase()

  let ext: 'png' | 'jpg' | 'webp' | 'gif' | undefined
  if (rawExt) {
    ext = IMAGE_EXTENSION_MAP[rawExt]
    if (!ext) {
      throw createError({ statusCode: 400, message: 'Unsupported image type. Use PNG, JPG, WEBP, or GIF.' })
    }
  }
  else {
    ext = IMAGE_MIME_TO_EXT[normalizedReported]
  }

  if (!ext) {
    throw createError({ statusCode: 400, message: 'Unsupported image type. Use PNG, JPG, WEBP, or GIF.' })
  }

  if (hasDangerousMarkupSignature(data)) {
    throw createError({ statusCode: 400, message: 'Invalid image file content.' })
  }

  return {
    ext,
    contentType: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
  }
}
