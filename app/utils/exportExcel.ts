import type { AppCurrency, FinancialReportDTO } from '#shared/types/domain'
import { buildXlsxWorkbook } from '#shared/utils/xlsxExport'

function triggerBlobDownload(bytes: Uint8Array, mimeType: string, filename: string) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy.buffer], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function roundKhrValue(val: number): number {
  return Math.abs(val) >= 100 ? Math.round(val / 100) * 100 : Math.round(val)
}

function convertValue(amount: number, sourceCurrency: string, displayCurrency: AppCurrency, exchangeRateKhr: number): number {
  const safe = Number.isFinite(amount) ? amount : 0
  const src = (sourceCurrency || 'USD').toUpperCase()
  const rate = exchangeRateKhr > 0 ? exchangeRateKhr : 4100

  if (src === displayCurrency)
    return displayCurrency === 'KHR' ? roundKhrValue(safe) : Number(safe.toFixed(2))
  if (src === 'USD' && displayCurrency === 'KHR')
    return roundKhrValue(safe * rate)
  if (src === 'KHR' && displayCurrency === 'USD')
    return Number((safe / rate).toFixed(2))
  return Number(safe.toFixed(2))
}

export function downloadFinancialReportXlsx(
  report: FinancialReportDTO,
  opts: {
    schoolName?: string
    displayCurrency: AppCurrency
    exchangeRateKhr: number
  },
) {
  const cur = opts.displayCurrency
  const rate = opts.exchangeRateKhr

  const summaryRows = [
    ['School / Center', opts.schoolName || 'Class Manager'],
    ['Report Period', `${report.from} to ${report.to}`],
    ['Display Currency', cur],
    ['Exchange Rate (USD -> KHR)', rate],
    ['Daily Revenue (Today)', convertValue(report.dailyRevenue, 'USD', cur, rate)],
    ['Monthly Revenue (This Month)', convertValue(report.monthlyRevenue, 'USD', cur, rate)],
    ['Yearly Revenue (This Year)', convertValue(report.yearlyRevenue, 'USD', cur, rate)],
    ['Filtered Period Collected', convertValue(report.filteredRevenue, 'USD', cur, rate)],
    ['Total Unpaid Tuition', convertValue(report.totalUnpaidTuition, 'USD', cur, rate)],
    ['Total Outstanding Balance', convertValue(report.totalOutstandingBalance, 'USD', cur, rate)],
    ['Unpaid / Partial Invoices Count', report.unpaidInvoiceCount],
  ]

  const paymentRows = report.payments.map(p => [
    p.receiptNumber || '—',
    p.studentCode || '—',
    p.studentName,
    p.className || 'Unassigned',
    p.period,
    convertValue(p.amount, p.currency, cur, rate),
    convertValue(p.paidAmount, p.currency, cur, rate),
    convertValue(p.remaining, p.currency, cur, rate),
    p.status.toUpperCase(),
    p.paymentMethod,
    p.paidAt ? p.paidAt.slice(0, 10) : '—',
    p.referenceNo || '',
    p.note || '',
  ])

  const bytes = buildXlsxWorkbook([
    {
      name: 'Summary',
      headers: ['Metric', 'Value'],
      rows: summaryRows,
      colWidths: [34, 28],
    },
    {
      name: 'Payments',
      headers: [
        'Receipt #',
        'Student ID',
        'Student Name',
        'Class',
        'Month',
        `Fee (${cur})`,
        `Paid (${cur})`,
        `Remaining (${cur})`,
        'Status',
        'Method',
        'Payment Date',
        'Reference #',
        'Note',
      ],
      rows: paymentRows,
      colWidths: [20, 16, 26, 22, 12, 14, 14, 14, 12, 16, 14, 18, 28],
    },
  ])

  const filename = `financial-report-${report.from}-to-${report.to}.xlsx`
  triggerBlobDownload(
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename,
  )
}
