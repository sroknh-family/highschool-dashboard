import type { AppCurrency, FinancialReportDTO, ReceiptDTO } from '#shared/types/domain'
import { buildPdfFromJpegPages } from '#shared/utils/pdfBuilder'

const FONT_STACK = '"Geist", "Noto Sans Khmer", "Khmer OS", Arial, sans-serif'

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function triggerPdfDownload(bytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  triggerBlobDownload(new Blob([copy.buffer], { type: 'application/pdf' }), filename)
}

async function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(b => resolve(b), type, quality)
  })
  if (!blob)
    throw new Error('Failed to render document image')
  return blob
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.94)
  return new Uint8Array(await blob.arrayBuffer())
}

function normalizeCurrency(currency: string): string {
  const raw = (currency || 'USD').trim().toUpperCase()
  if (raw === 'KHR' || raw === 'RIEL' || raw === 'REIL' || raw === '៛')
    return 'KHR'
  return raw
}

function formatMoneyText(amount: number, sourceCurrency: string, displayCurrency: AppCurrency, rate: number): string {
  const src = normalizeCurrency(sourceCurrency)
  const safeRate = rate > 0 ? rate : 4100
  let val = Number.isFinite(amount) ? amount : 0
  if (src === 'USD' && displayCurrency === 'KHR')
    val = Math.round((val * safeRate) / 100) * 100
  else if (src === 'KHR' && displayCurrency === 'USD')
    val = val / safeRate

  if (displayCurrency === 'KHR')
    return `${new Intl.NumberFormat('en-US').format(Math.round(val))} KHR`
  const formatted = Number.isInteger(val) ? String(val) : val.toFixed(2)
  return `$${formatted}`
}

function splitGraphemes(text: string): string[] {
  try {
    const Seg = (Intl as { Segmenter?: new (locale?: string, opts?: { granularity: string }) => { segment: (input: string) => Iterable<{ segment: string }> } }).Segmenter
    if (typeof Seg === 'function') {
      const seg = new Seg(undefined, { granularity: 'grapheme' })
      return Array.from(seg.segment(text), item => item.segment)
    }
  }
  catch {}
  return Array.from(text)
}

/** Fit single-line text into `maxWidth` without splitting Khmer or Unicode grapheme clusters. */
function fitCanvasText(ctx: CanvasRenderingContext2D, raw: string, maxWidth: number): string {
  const text = String(raw || '')
  if (!text || ctx.measureText(text).width <= maxWidth)
    return text

  const ellipsis = '…'
  const clusters = splitGraphemes(text)
  let current = ''
  for (const cluster of clusters) {
    const candidate = `${current}${cluster}${ellipsis}`
    if (ctx.measureText(candidate).width > maxWidth) {
      return current ? `${current}${ellipsis}` : ellipsis
    }
    current += cluster
  }
  return current
}

/** Wrap multi-line text safely at word or grapheme boundaries up to `maxLines`. */
function wrapCanvasText(ctx: CanvasRenderingContext2D, raw: string, maxWidth: number, maxLines = 2): string[] {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!cleaned)
    return ['—']
  if (ctx.measureText(cleaned).width <= maxWidth)
    return [cleaned]

  const words = cleaned.split(' ')
  const lines: string[] = []
  let line = ''

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate
      continue
    }

    if (line) {
      lines.push(line)
      line = word
      if (lines.length === maxLines - 1)
        break
    }
    else {
      // Single long word: trim safely by grapheme
      lines.push(fitCanvasText(ctx, word, maxWidth))
      line = ''
      if (lines.length === maxLines)
        return lines
    }
  }

  const consumedLength = lines.join(' ').length
  const remainingText = cleaned.slice(consumedLength).trim() || line
  if (remainingText && lines.length < maxLines) {
    lines.push(fitCanvasText(ctx, remainingText, maxWidth))
  }
  return lines
}

async function loadImageSafe(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined')
    return null
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    const timer = setTimeout(() => resolve(null), 2_500)
    img.onload = () => {
      clearTimeout(timer)
      resolve(img)
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve(null)
    }
    img.src = url
  })
}

async function renderReceiptCanvas(
  receipt: ReceiptDTO,
  opts: {
    displayCurrency: AppCurrency
    exchangeRateKhr: number
    logoUrl?: string | null
  },
): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready)
    await document.fonts.ready.catch(() => {})

  const width = 1240
  const height = 1754
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx)
    throw new Error('Canvas 2D context unavailable')

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const logo = await loadImageSafe(opts.logoUrl)

  // Navy header bar
  ctx.fillStyle = '#1e3a5f'
  ctx.fillRect(72, 72, width - 144, 156)

  let titleStartX = 112
  if (logo) {
    try {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(108, 106, 88, 88)
      ctx.drawImage(logo, 112, 110, 80, 80)
      titleStartX = 216
    }
    catch {
      titleStartX = 112
    }
  }

  ctx.fillStyle = '#ffffff'
  ctx.font = `bold 38px ${FONT_STACK}`
  ctx.fillText(fitCanvasText(ctx, receipt.school_name_snapshot || 'Class Manager', 620), titleStartX, 144)

  ctx.fillStyle = '#cbd5e1'
  ctx.font = `22px ${FONT_STACK}`
  ctx.fillText('OFFICIAL PAYMENT RECEIPT', titleStartX, 188)

  // Receipt number + payment status pill on top right
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'right'
  ctx.font = `bold 28px ${FONT_STACK}`
  ctx.fillText(receipt.receipt_number, width - 112, 144)

  const statusText = receipt.amount_paid <= 0 && receipt.remaining_balance <= 0
    ? 'WAIVED'
    : receipt.remaining_balance > 0
      ? 'PARTIAL PAYMENT'
      : 'PAID IN FULL'
  const statusColor = receipt.remaining_balance > 0 ? '#f59e0b' : '#10b981'
  ctx.fillStyle = statusColor
  ctx.font = `bold 20px ${FONT_STACK}`
  ctx.fillText(statusText, width - 112, 188)
  ctx.textAlign = 'left'

  const methodText = String(receipt.payment_method).toUpperCase().replace('_', ' ')
  const rows: Array<[string, string[]]> = [
    ['Student Name', [fitCanvasText(ctx, receipt.student_name_snapshot, 640)]],
    ['Student ID', [receipt.student_code_snapshot || '—']],
    ['Class(es)', wrapCanvasText(ctx, receipt.class_name_snapshot || 'General', 640, 2)],
    ['Billing Month', [receipt.period.slice(0, 7)]],
    ['Payment Method', [methodText]],
    ...(receipt.reference_no ? [['Bank / PayWay Ref #', [fitCanvasText(ctx, receipt.reference_no, 640)]] as [string, string[]]] : []),
    ['Payment Date', [new Date(receipt.payment_date).toLocaleString()]],
    ['Issued By', [fitCanvasText(ctx, receipt.issued_by_name || 'Admin', 640)]],
    ['Note', wrapCanvasText(ctx, receipt.note || '—', 640, 2)],
  ]

  let y = 328
  const rowStep = 74
  const cardHeight = 40 + rows.length * rowStep + 20

  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 2
  ctx.strokeRect(72, 268, width - 144, cardHeight)

  for (const [label, lines] of rows) {
    ctx.fillStyle = '#64748b'
    ctx.font = `24px ${FONT_STACK}`
    ctx.fillText(label, 112, y)

    ctx.fillStyle = '#0f172a'
    ctx.font = `bold 24px ${FONT_STACK}`
    ctx.textAlign = 'right'
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, width - 112, y + idx * 30)
    })
    ctx.textAlign = 'left'

    const dividerY = y + (lines.length > 1 ? 46 : 26)
    ctx.strokeStyle = '#f1f5f9'
    ctx.beginPath()
    ctx.moveTo(112, dividerY)
    ctx.lineTo(width - 112, dividerY)
    ctx.stroke()

    y += rowStep
  }

  // Summary box dynamically positioned below details
  const boxTop = 268 + cardHeight + 36
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(72, boxTop, width - 144, 210)
  ctx.strokeStyle = '#1e3a5f'
  ctx.lineWidth = 2
  ctx.strokeRect(72, boxTop, width - 144, 210)

  ctx.fillStyle = '#475569'
  ctx.font = `26px ${FONT_STACK}`
  ctx.fillText('Amount Paid', 112, boxTop + 74)
  ctx.fillText('Remaining Balance', 112, boxTop + 158)

  ctx.textAlign = 'right'
  ctx.fillStyle = '#0f172a'
  ctx.font = `bold 40px ${FONT_STACK}`
  ctx.fillText(formatMoneyText(receipt.amount_paid, receipt.currency, opts.displayCurrency, opts.exchangeRateKhr), width - 112, boxTop + 78)

  ctx.fillStyle = receipt.remaining_balance > 0 ? '#dc2626' : '#059669'
  ctx.font = `bold 32px ${FONT_STACK}`
  ctx.fillText(formatMoneyText(receipt.remaining_balance, receipt.currency, opts.displayCurrency, opts.exchangeRateKhr), width - 112, boxTop + 160)
  ctx.textAlign = 'left'

  ctx.fillStyle = '#64748b'
  ctx.font = `20px ${FONT_STACK}`
  ctx.fillText(`Receipt Ref: ${receipt.receipt_number} · Generated on ${new Date().toLocaleDateString()}`, 72, height - 110)
  ctx.fillStyle = '#94a3b8'
  ctx.fillText('Official tuition record — please keep for verification.', 72, height - 76)

  return canvas
}

export async function downloadReceiptPdf(
  receipt: ReceiptDTO,
  opts: {
    displayCurrency: AppCurrency
    exchangeRateKhr: number
    logoUrl?: string | null
  },
) {
  const canvas = await renderReceiptCanvas(receipt, opts)
  const jpegBytes = await canvasToJpegBytes(canvas)
  const pdfBytes = buildPdfFromJpegPages(
    [{ jpegBytes, widthPx: canvas.width, heightPx: canvas.height }],
    {
      title: `Receipt ${receipt.receipt_number} - ${receipt.student_name_snapshot}`,
      author: receipt.school_name_snapshot || 'Class Manager',
      creator: 'Class Manager Portal',
    },
  )
  triggerPdfDownload(pdfBytes, `${receipt.receipt_number}.pdf`)
}

export async function saveOrShareReceiptImage(
  receipt: ReceiptDTO,
  opts: {
    displayCurrency: AppCurrency
    exchangeRateKhr: number
    logoUrl?: string | null
  },
): Promise<'shared' | 'downloaded'> {
  const canvas = await renderReceiptCanvas(receipt, opts)
  const pngBlob = await canvasToBlob(canvas, 'image/png')
  const filename = `${receipt.receipt_number}.png`

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    const file = new File([pngBlob], filename, { type: 'image/png' })
    const navWithCanShare = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
    if (!navWithCanShare.canShare || navWithCanShare.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Receipt ${receipt.receipt_number}`,
        })
        return 'shared'
      }
      catch (err: any) {
        if (err?.name === 'AbortError')
          return 'shared'
      }
    }
  }

  triggerBlobDownload(pngBlob, filename)
  return 'downloaded'
}

export async function downloadFinancialReportPdf(
  report: FinancialReportDTO,
  opts: {
    schoolName?: string
    displayCurrency: AppCurrency
    exchangeRateKhr: number
  },
) {
  if (typeof document !== 'undefined' && document.fonts?.ready)
    await document.fonts.ready.catch(() => {})

  const width = 1240
  const height = 1754
  const rowsFirstPage = 16
  const rowsNextPages = 19

  const chunks: typeof report.payments[] = []
  if (report.payments.length === 0) {
    chunks.push([])
  }
  else {
    chunks.push(report.payments.slice(0, rowsFirstPage))
    for (let i = rowsFirstPage; i < report.payments.length; i += rowsNextPages) {
      chunks.push(report.payments.slice(i, i + rowsNextPages))
    }
  }

  const totalPages = chunks.length
  const pages: Array<{ jpegBytes: Uint8Array, widthPx: number, heightPx: number }> = []

  const totalFee = report.payments.reduce((sum, p) => sum + p.amount, 0)
  const totalPaid = report.payments.reduce((sum, p) => sum + p.paidAmount, 0)
  const totalRem = report.payments.reduce((sum, p) => sum + p.remaining, 0)

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx)
      continue

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)

    // Header
    ctx.fillStyle = '#1e3a5f'
    ctx.fillRect(64, 56, width - 128, 120)
    ctx.fillStyle = '#ffffff'
    ctx.font = `bold 32px ${FONT_STACK}`
    ctx.fillText(fitCanvasText(ctx, `${opts.schoolName || 'Class Manager'} — Financial Report`, width - 200), 96, 110)
    ctx.fillStyle = '#cbd5e1'
    ctx.font = `20px ${FONT_STACK}`
    ctx.fillText(`Period: ${report.from} to ${report.to} · Currency: ${opts.displayCurrency} · Invoices: ${report.payments.length}`, 96, 150)

    let tableStartY = 216
    if (pageIdx === 0) {
      const kpis: Array<[string, string]> = [
        ['Daily Revenue', formatMoneyText(report.dailyRevenue, 'USD', opts.displayCurrency, opts.exchangeRateKhr)],
        ['Monthly Revenue', formatMoneyText(report.monthlyRevenue, 'USD', opts.displayCurrency, opts.exchangeRateKhr)],
        ['Yearly Revenue', formatMoneyText(report.yearlyRevenue, 'USD', opts.displayCurrency, opts.exchangeRateKhr)],
        ['Outstanding', formatMoneyText(report.totalOutstandingBalance, 'USD', opts.displayCurrency, opts.exchangeRateKhr)],
      ]
      const cardW = (width - 128 - 36) / 4
      kpis.forEach(([label, val], idx) => {
        const x = 64 + idx * (cardW + 12)
        ctx.fillStyle = '#f8fafc'
        ctx.fillRect(x, 198, cardW, 108)
        ctx.strokeStyle = '#cbd5e1'
        ctx.lineWidth = 1.5
        ctx.strokeRect(x, 198, cardW, 108)

        ctx.fillStyle = '#64748b'
        ctx.font = `18px ${FONT_STACK}`
        ctx.fillText(label, x + 16, 234)

        ctx.fillStyle = '#0f172a'
        ctx.font = `bold 24px ${FONT_STACK}`
        ctx.fillText(fitCanvasText(ctx, val, cardW - 32), x + 16, 278)
      })
      tableStartY = 340
    }

    // Table Header
    ctx.fillStyle = '#1e3a5f'
    ctx.fillRect(64, tableStartY, width - 128, 46)
    ctx.fillStyle = '#ffffff'
    ctx.font = `bold 17px ${FONT_STACK}`
    ctx.fillText('Student', 78, tableStartY + 29)
    ctx.fillText('Class', 310, tableStartY + 29)
    ctx.fillText('Month', 515, tableStartY + 29)
    ctx.fillText('Fee', 615, tableStartY + 29)
    ctx.fillText('Paid', 740, tableStartY + 29)
    ctx.fillText('Left', 865, tableStartY + 29)
    ctx.fillText('Method / Ref', 980, tableStartY + 29)
    ctx.textAlign = 'right'
    ctx.fillText('Status', width - 78, tableStartY + 29)
    ctx.textAlign = 'left'

    const slice = chunks[pageIdx] ?? []
    let rowY = tableStartY + 82

    if (slice.length === 0) {
      ctx.fillStyle = '#f8fafc'
      ctx.fillRect(64, tableStartY + 56, width - 128, 96)
      ctx.fillStyle = '#64748b'
      ctx.font = `20px ${FONT_STACK}`
      ctx.fillText('No payment records match the selected date range or filters.', 96, tableStartY + 112)
      rowY = tableStartY + 180
    }
    else {
      slice.forEach((p, idx) => {
        if (idx % 2 === 1) {
          ctx.fillStyle = '#f8fafc'
          ctx.fillRect(64, rowY - 30, width - 128, 56)
        }

        ctx.fillStyle = '#0f172a'
        ctx.font = `17px ${FONT_STACK}`
        ctx.fillText(fitCanvasText(ctx, p.studentName, 220), 78, rowY)

        ctx.fillStyle = '#475569'
        ctx.fillText(fitCanvasText(ctx, p.className || '—', 195), 310, rowY)
        ctx.fillText(p.period, 515, rowY)
        ctx.fillText(formatMoneyText(p.amount, p.currency, opts.displayCurrency, opts.exchangeRateKhr), 615, rowY)

        ctx.fillStyle = '#059669'
        ctx.fillText(formatMoneyText(p.paidAmount, p.currency, opts.displayCurrency, opts.exchangeRateKhr), 740, rowY)

        ctx.fillStyle = p.remaining > 0 ? '#dc2626' : '#475569'
        ctx.fillText(formatMoneyText(p.remaining, p.currency, opts.displayCurrency, opts.exchangeRateKhr), 865, rowY)

        ctx.fillStyle = '#475569'
        const methodRef = p.referenceNo ? `${p.paymentMethod} · ${p.referenceNo}` : p.paymentMethod
        ctx.fillText(fitCanvasText(ctx, methodRef, 125), 980, rowY)

        ctx.textAlign = 'right'
        ctx.fillStyle = '#0f172a'
        ctx.fillText(p.status.toUpperCase(), width - 78, rowY)
        ctx.textAlign = 'left'

        ctx.strokeStyle = '#e2e8f0'
        ctx.beginPath()
        ctx.moveTo(64, rowY + 18)
        ctx.lineTo(width - 64, rowY + 18)
        ctx.stroke()

        rowY += 58
      })
    }

    // On final page, render bold Totals bar + compact Class Breakdown if vertical room exists
    if (pageIdx === totalPages - 1 && report.payments.length > 0) {
      ctx.fillStyle = '#f1f5f9'
      ctx.fillRect(64, rowY - 22, width - 128, 48)
      ctx.strokeStyle = '#1e3a5f'
      ctx.beginPath()
      ctx.moveTo(64, rowY - 22)
      ctx.lineTo(width - 64, rowY - 22)
      ctx.stroke()

      ctx.fillStyle = '#0f172a'
      ctx.font = `bold 18px ${FONT_STACK}`
      ctx.fillText('TOTAL', 78, rowY + 8)
      ctx.fillText(formatMoneyText(totalFee, 'USD', opts.displayCurrency, opts.exchangeRateKhr), 615, rowY + 8)
      ctx.fillText(formatMoneyText(totalPaid, 'USD', opts.displayCurrency, opts.exchangeRateKhr), 740, rowY + 8)
      ctx.fillText(formatMoneyText(totalRem, 'USD', opts.displayCurrency, opts.exchangeRateKhr), 865, rowY + 8)
      rowY += 68

      if (report.revenueByClass.length > 0 && rowY < height - 220) {
        ctx.fillStyle = '#1e3a5f'
        ctx.font = `bold 20px ${FONT_STACK}`
        ctx.fillText('Revenue by Class', 64, rowY)
        rowY += 28
        const maxClasses = Math.min(report.revenueByClass.length, Math.floor((height - 110 - rowY) / 34))
        for (let i = 0; i < maxClasses; i++) {
          const c = report.revenueByClass[i]!
          ctx.fillStyle = '#334155'
          ctx.font = `17px ${FONT_STACK}`
          ctx.fillText(fitCanvasText(ctx, `${c.className} (${c.count})`, 420), 78, rowY)
          ctx.fillStyle = '#059669'
          ctx.fillText(`Collected: ${formatMoneyText(c.collected, 'USD', opts.displayCurrency, opts.exchangeRateKhr)}`, 520, rowY)
          ctx.fillStyle = '#dc2626'
          ctx.fillText(`Outstanding: ${formatMoneyText(c.outstanding, 'USD', opts.displayCurrency, opts.exchangeRateKhr)}`, 820, rowY)
          rowY += 32
        }
      }
    }

    ctx.fillStyle = '#94a3b8'
    ctx.font = `17px ${FONT_STACK}`
    ctx.fillText(`Generated ${new Date().toLocaleDateString()}`, 64, height - 48)
    ctx.textAlign = 'right'
    ctx.fillText(`Page ${pageIdx + 1} of ${totalPages}`, width - 64, height - 48)
    ctx.textAlign = 'left'

    const jpegBytes = await canvasToJpegBytes(canvas)
    pages.push({ jpegBytes, widthPx: width, heightPx: height })
  }

  const pdfBytes = buildPdfFromJpegPages(pages, {
    title: `Financial Report ${report.from} to ${report.to}`,
    author: opts.schoolName || 'Class Manager',
    creator: 'Class Manager Portal',
  })
  triggerPdfDownload(pdfBytes, `financial-report-${report.from}-to-${report.to}.pdf`)
}
