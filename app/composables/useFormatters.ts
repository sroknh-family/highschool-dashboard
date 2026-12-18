import type { AnnouncementCategory, DocumentCategory, PaymentMethod } from '#shared/types/domain'
import { ANNOUNCEMENT_CATEGORIES, DOCUMENT_CATEGORIES, formatClassDisplayName } from '#shared/constants/content'

export function useFormatters() {
  const { displayCurrency, t } = useLocale()
  const { exchangeRateKhr } = useSchoolSettings()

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

  function formatTime(tStr: string): string {
    return tStr.slice(0, 5)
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

  function normalizeCurrencyCode(currency = 'USD'): string {
    const raw = (currency || 'USD').trim().toUpperCase()
    if (raw === 'KHR' || raw === 'RIEL' || raw === 'REIL' || raw === '៛')
      return 'KHR'
    return raw
  }

  function formatPrice(price: number | null | undefined, currency = 'USD'): string {
    const safe = Number.isFinite(Number(price)) ? Number(price) : 0
    const cur = normalizeCurrencyCode(currency)
    if (cur === 'KHR') {
      const rounded = Math.abs(safe) >= 100 ? Math.round(safe / 100) * 100 : Math.round(safe)
      return `${new Intl.NumberFormat('en-US').format(rounded)} ៛`
    }
    const formatted = Number.isInteger(safe) ? String(safe) : safe.toFixed(2)
    if (cur === 'USD')
      return `$${formatted}`
    return `${formatted} ${cur}`
  }

  /**
   * Formats an amount using the user's active display currency (USD or KHR),
   * converting across USD <-> KHR using the configured school exchange rate.
   */
  function formatMoney(amount: number | null | undefined, sourceCurrency = 'USD'): string {
    const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0
    const src = normalizeCurrencyCode(sourceCurrency)
    const target = displayCurrency.value
    const rate = exchangeRateKhr.value

    if (src === target)
      return formatPrice(safe, target)

    if (src === 'USD' && target === 'KHR')
      return formatPrice(safe * rate, 'KHR')

    if (src === 'KHR' && target === 'USD')
      return formatPrice(safe / rate, 'USD')

    return formatPrice(safe, src)
  }

  function formatPaymentMethod(method: PaymentMethod | string | null | undefined): string {
    if (method === 'bank_transfer')
      return t('method.bank_transfer')
    if (method === 'khqr')
      return t('method.khqr')
    if (method === 'card')
      return t('method.card')
    return t('method.cash')
  }

  function formatClassLabel(
    cls: { subject: string, grade?: string | null, group_name?: string | null } | null | undefined,
  ): string {
    return formatClassDisplayName(cls)
  }

  return {
    formatBytes,
    formatDate,
    formatDateTime,
    formatTime,
    formatPrice,
    formatMoney,
    formatPaymentMethod,
    formatClassLabel,
    documentFileIcon,
    documentCategoryLabel,
    announcementCategoryLabel,
  }
}
