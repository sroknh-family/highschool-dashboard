import type { AppCurrency, FinancialReportDTO, ReceiptDTO } from '#shared/types/domain'
import { buildPdfFromJpegPages } from '#shared/utils/pdfBuilder'

function triggerPdfDownload(bytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy.buffer], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(b => resolve(b), 'image/jpeg', 0.92)
  })
  if (!blob)
    throw new Error('Failed to render PDF image')
  const buf = await blob.arrayBuffer()
  return new Uint8Array(buf)
}

function formatMoneyText(amount: number, sourceCurrency: string, displayCurrency: AppCurrency, rate: number): string {
  const src = (sourceCurrency || 'USD').toUpperCase()
  let val = Number.isFinite(amount) ? amount : 0
  if (src === 'USD' && displayCurrency === 'KHR')
    val = Math.round((val * rate) / 100) * 100
  else if (src === 'KHR' && displayCurrency === 'USD')
    val = val / rate

  if (displayCurrency === 'KHR')
    return `${new Intl.NumberFormat('en-US').format(Math.round(val))} KHR`
  const formatted = Number.isInteger(val) ? String(val) : val.toFixed(2)
  return `$${formatted}`
}

export async function downloadReceiptPdf(
  receipt: ReceiptDTO,
  opts: {
    displayCurrency: AppCurrency
    exchangeRateKhr: number
  },
) {
  if (typeof document !== 'undefined' && document.fonts?.ready)
    await document.fonts.ready.catch(() => {})

  const width = 1190
  const height = 1684
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx)
    return

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  // Navy header bar
  ctx.fillStyle = '#1e3a5f'
  ctx.fillRect(72, 72, width - 144, 148)

  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 40px "Geist", "Noto Sans Khmer", sans-serif'
  ctx.fillText(receipt.school_name_snapshot || 'Class Manager', 112, 142)

  ctx.fillStyle = '#cbd5e1'
  ctx.font = '24px "Geist", "Noto Sans Khmer", sans-serif'
  ctx.fillText('OFFICIAL PAYMENT RECEIPT', 112, 188)

  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'right'
  ctx.font = 'bold 28px "Geist", "Noto Sans Khmer", sans-serif'
  ctx.fillText(receipt.receipt_number, width - 112, 154)
  ctx.textAlign = 'left'

  // Details card
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 2
  ctx.strokeRect(72, 260, width - 144, 720)

  const rows: Array<[string, string]> = [
    ['Student Name', receipt.student_name_snapshot],
    ['Student ID', receipt.student_code_snapshot || '—'],
    ['Class', receipt.class_name_snapshot || 'General'],
    ['Billing Month', receipt.period.slice(0, 7)],
    ['Payment Method', String(receipt.payment_method).toUpperCase().replace('_', ' ')],
    ['Payment Date', new Date(receipt.payment_date).toLocaleString()],
    ['Issued By', receipt.issued_by_name || 'Admin'],
    ['Note', receipt.note || '—'],
  ]

  let y = 330
  for (const [label, value] of rows) {
    ctx.fillStyle = '#64748b'
    ctx.font = '24px "Geist", "Noto Sans Khmer", sans-serif'
    ctx.fillText(label, 112, y)

    ctx.fillStyle = '#0f172a'
    ctx.font = 'bold 24px "Geist", "Noto Sans Khmer", sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(value.slice(0, 48), width - 112, y)
    ctx.textAlign = 'left'

    ctx.strokeStyle = '#f1f5f9'
    ctx.beginPath()
    ctx.moveTo(112, y + 26)
    ctx.lineTo(width - 112, y + 26)
    ctx.stroke()

    y += 78
  }

  // Highlight amount summary box
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(72, 1020, width - 144, 210)
  ctx.strokeStyle = '#1e3a5f'
  ctx.lineWidth = 2
  ctx.strokeRect(72, 1020, width - 144, 210)

  ctx.fillStyle = '#475569'
  ctx.font = '26px "Geist", "Noto Sans Khmer", sans-serif'
  ctx.fillText('Amount Paid', 112, 1094)
  ctx.fillText('Remaining Balance', 112, 1178)

  ctx.textAlign = 'right'
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 38px "Geist", "Noto Sans Khmer", sans-serif'
  ctx.fillText(formatMoneyText(receipt.amount_paid, receipt.currency, opts.displayCurrency, opts.exchangeRateKhr), width - 112, 1098)

  ctx.fillStyle = receipt.remaining_balance > 0 ? '#dc2626' : '#059669'
  ctx.font = 'bold 30px "Geist", "Noto Sans Khmer", sans-serif'
  ctx.fillText(formatMoneyText(receipt.remaining_balance, receipt.currency, opts.displayCurrency, opts.exchangeRateKhr), width - 112, 1180)
  ctx.textAlign = 'left'

  ctx.fillStyle = '#94a3b8'
  ctx.font = '20px "Geist", "Noto Sans Khmer", sans-serif'
  ctx.fillText(`Generated on ${new Date().toLocaleDateString()} · Thank you for your payment.`, 72, 1580)

  const jpegBytes = await canvasToJpegBytes(canvas)
  const pdfBytes = buildPdfFromJpegPages([{ jpegBytes, widthPx: width, heightPx: height }])
  triggerPdfDownload(pdfBytes, `${receipt.receipt_number}.pdf`)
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

  const width = 1190
  const height = 1684
  const rowsPerPage = 16
  const totalPages = Math.max(1, Math.ceil(report.payments.length / rowsPerPage))
  const pages: Array<{ jpegBytes: Uint8Array, widthPx: number, heightPx: number }> = []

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
    ctx.font = 'bold 34px "Geist", "Noto Sans Khmer", sans-serif'
    ctx.fillText(`${opts.schoolName || 'Class Manager'} — Financial Report`, 96, 112)
    ctx.fillStyle = '#cbd5e1'
    ctx.font = '20px "Geist", "Noto Sans Khmer", sans-serif'
    ctx.fillText(`Period: ${report.from} to ${report.to} · Currency: ${opts.displayCurrency}`, 96, 152)

    let tableStartY = 220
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
        ctx.fillRect(x, 200, cardW, 110)
        ctx.strokeStyle = '#cbd5e1'
        ctx.lineWidth = 1.5
        ctx.strokeRect(x, 200, cardW, 110)

        ctx.fillStyle = '#64748b'
        ctx.font = '18px "Geist", "Noto Sans Khmer", sans-serif'
        ctx.fillText(label, x + 16, 238)

        ctx.fillStyle = '#0f172a'
        ctx.font = 'bold 26px "Geist", "Noto Sans Khmer", sans-serif'
        ctx.fillText(val, x + 16, 282)
      })
      tableStartY = 350
    }

    // Table Header
    ctx.fillStyle = '#1e3a5f'
    ctx.fillRect(64, tableStartY, width - 128, 46)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 18px "Geist", "Noto Sans Khmer", sans-serif'
    ctx.fillText('Student', 80, tableStartY + 30)
    ctx.fillText('Class', 360, tableStartY + 30)
    ctx.fillText('Month', 590, tableStartY + 30)
    ctx.fillText('Fee', 720, tableStartY + 30)
    ctx.fillText('Paid', 850, tableStartY + 30)
    ctx.fillText('Status', 1000, tableStartY + 30)

    const slice = report.payments.slice(pageIdx * rowsPerPage, (pageIdx + 1) * rowsPerPage)
    let rowY = tableStartY + 86
    for (const p of slice) {
      ctx.fillStyle = '#0f172a'
      ctx.font = '18px "Geist", "Noto Sans Khmer", sans-serif'
      ctx.fillText(p.studentName.slice(0, 24), 80, rowY)
      ctx.fillStyle = '#475569'
      ctx.fillText((p.className || '—').slice(0, 18), 360, rowY)
      ctx.fillText(p.period, 590, rowY)
      ctx.fillText(formatMoneyText(p.amount, p.currency, opts.displayCurrency, opts.exchangeRateKhr), 720, rowY)
      ctx.fillStyle = '#0f172a'
      ctx.fillText(formatMoneyText(p.paidAmount, p.currency, opts.displayCurrency, opts.exchangeRateKhr), 850, rowY)
      ctx.fillText(p.status.toUpperCase(), 1000, rowY)

      ctx.strokeStyle = '#e2e8f0'
      ctx.beginPath()
      ctx.moveTo(64, rowY + 20)
      ctx.lineTo(width - 64, rowY + 20)
      ctx.stroke()

      rowY += 64
    }

    ctx.fillStyle = '#94a3b8'
    ctx.font = '18px "Geist", "Noto Sans Khmer", sans-serif'
    ctx.fillText(`Page ${pageIdx + 1} of ${totalPages}`, width - 190, height - 48)

    const jpegBytes = await canvasToJpegBytes(canvas)
    pages.push({ jpegBytes, widthPx: width, heightPx: height })
  }

  const pdfBytes = buildPdfFromJpegPages(pages)
  triggerPdfDownload(pdfBytes, `financial-report-${report.from}-to-${report.to}.pdf`)
}
