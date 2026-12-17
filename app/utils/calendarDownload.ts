export function sanitizeIcsFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const base = cleaned || 'sroknh-schedule'
  return base.endsWith('.ics') ? base : `${base}.ics`
}

export function downloadIcsFile(content: string, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return

  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = sanitizeIcsFilename(filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
