import type { AnnouncementCategory, DocumentCategory } from '#shared/types/domain'
import { ANNOUNCEMENT_CATEGORIES, DOCUMENT_CATEGORIES } from '#shared/constants/content'

export function useFormatters() {
  function formatBytes(bytes: number | null | undefined): string {
    if (!bytes)
      return '—'
    if (bytes < 1024)
      return `${bytes} B`
    if (bytes < 1024 * 1024)
      return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  function formatDate(iso: string | null | undefined): string {
    if (!iso)
      return '—'
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  function formatDateTime(iso: string | null | undefined): string {
    if (!iso)
      return '—'
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  function formatTime(t: string): string {
    return t.slice(0, 5)
  }

  function documentFileIcon(mimeType: string | null | undefined, title = ''): string {
    const mime = (mimeType || '').toLowerCase()
    const lowerTitle = title.toLowerCase()
    if (mime.includes('pdf') || lowerTitle.endsWith('.pdf'))
      return 'i-lucide-file-text'
    if (mime.startsWith('image/'))
      return 'i-lucide-image'
    if (mime.includes('spreadsheet') || mime.includes('excel') || lowerTitle.endsWith('.csv') || lowerTitle.endsWith('.xlsx'))
      return 'i-lucide-file-spreadsheet'
    if (mime.includes('presentation') || mime.includes('powerpoint'))
      return 'i-lucide-presentation'
    return 'i-lucide-file'
  }

  function documentCategoryLabel(category: DocumentCategory | string | undefined): string {
    return DOCUMENT_CATEGORIES.find(c => c.value === category)?.label || 'General'
  }

  function announcementCategoryLabel(category: AnnouncementCategory | string | undefined): string {
    return ANNOUNCEMENT_CATEGORIES.find(c => c.value === category)?.label || 'General'
  }

  function formatPrice(price: number | null | undefined, currency = 'USD'): string {
    const safe = Number.isFinite(Number(price)) ? Number(price) : 0
    const formatted = Number.isInteger(safe) ? String(safe) : safe.toFixed(2)
    if (!currency || currency.toUpperCase() === 'USD')
      return `$${formatted}`
    return `${formatted} ${currency}`
  }

  function formatClassLabel(cls: { subject: string, grade?: string | null } | null | undefined): string {
    if (!cls)
      return ''
    return cls.grade ? `${cls.subject} · ${cls.grade}` : cls.subject
  }

  return {
    formatBytes,
    formatDate,
    formatDateTime,
    formatTime,
    formatPrice,
    formatClassLabel,
    documentFileIcon,
    documentCategoryLabel,
    announcementCategoryLabel,
  }
}
