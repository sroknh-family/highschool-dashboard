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

function convertValue(amountUsd: number, displayCurrency: AppCurrency, exchangeRateKhr: number): number {
  if (displayCurrency === 'KHR')
    return Math.round((amountUsd * exchangeRateKhr) / 100) * 100
  return Number(amountUsd.toFixed(2))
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
    ['Daily Revenue (Today)', convertValue(report.dailyRevenue, cur, rate)],
    ['Monthly Revenue (This Month)', convertValue(report.monthlyRevenue, cur, rate)],
    ['Yearly Revenue (This Year)', convertValue(report.yearlyRevenue, cur, rate)],
    ['Filtered Period Collected', convertValue(report.filteredRevenue, cur, rate)],
    ['Total Unpaid Tuition', convertValue(report.totalUnpaidTuition, cur, rate)],
    ['Total Outstanding Balance', convertValue(report.totalOutstandingBalance, cur, rate)],
    ['Unpaid / Partial Invoices Count', report.unpaidInvoiceCount],
  ]

  const paymentRows = report.payments.map(p => [
    p.receiptNumber || '—',
    p.studentCode || '—',
    p.studentName,
    p.className || 'Unassigned',
    p.period,
    convertValue(p.amount, cur, rate),
    convertValue(p.paidAmount, cur, rate),
    convertValue(p.remaining, cur, rate),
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
