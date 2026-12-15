import type { AppCurrency, FinancialReportDTO, PaymentsMonthDTO, StudentDTO } from '#shared/types/domain'
import type { XlsxCellInput, XlsxCellStyle } from '#shared/utils/xlsxExport'
import { formatClassDisplayName } from '#shared/constants/content'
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
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function normalizeCurrency(currency: string): AppCurrency {
  const raw = (currency || 'USD').trim().toUpperCase()
  if (raw === 'KHR' || raw === 'RIEL' || raw === 'REIL' || raw === '៛')
    return 'KHR'
  return 'USD'
}

function roundKhrValue(val: number): number {
  return Math.abs(val) >= 100 ? Math.round(val / 100) * 100 : Math.round(val)
}

function convertValue(amount: number, sourceCurrency: string, displayCurrency: AppCurrency, exchangeRateKhr: number): number {
  const safe = Number.isFinite(amount) ? amount : 0
  const src = normalizeCurrency(sourceCurrency)
  const rate = exchangeRateKhr > 0 ? exchangeRateKhr : 4100

  if (src === displayCurrency)
    return displayCurrency === 'KHR' ? roundKhrValue(safe) : Number(safe.toFixed(2))
  if (src === 'USD' && displayCurrency === 'KHR')
    return roundKhrValue(safe * rate)
  if (src === 'KHR' && displayCurrency === 'USD')
    return Number((safe / rate).toFixed(2))
  return Number(safe.toFixed(2))
}

function moneyStyle(cur: AppCurrency): XlsxCellStyle {
  return cur === 'KHR' ? 'khr' : 'usd'
}

function totalMoneyStyle(cur: AppCurrency): XlsxCellStyle {
  return cur === 'KHR' ? 'totalKhr' : 'totalUsd'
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
  const mStyle = moneyStyle(cur)
  const tStyle = totalMoneyStyle(cur)

  const summaryRows: XlsxCellInput[][] = [
    ['School / Center', opts.schoolName || 'Class Manager'],
    ['Report Period', `${report.from} to ${report.to}`],
    ['Display Currency', cur],
    ['Exchange Rate (USD -> KHR)', rate],
    ['Exported At', new Date().toLocaleString()],
    ['Daily Revenue (Today)', { value: convertValue(report.dailyRevenue, 'USD', cur, rate), style: mStyle }],
    ['Monthly Revenue (This Month)', { value: convertValue(report.monthlyRevenue, 'USD', cur, rate), style: mStyle }],
    ['Yearly Revenue (This Year)', { value: convertValue(report.yearlyRevenue, 'USD', cur, rate), style: mStyle }],
    ['Filtered Period Collected', { value: convertValue(report.filteredRevenue, 'USD', cur, rate), style: mStyle }],
    ['Total Unpaid Tuition', { value: convertValue(report.totalUnpaidTuition, 'USD', cur, rate), style: mStyle }],
    ['Total Outstanding Balance', { value: convertValue(report.totalOutstandingBalance, 'USD', cur, rate), style: mStyle }],
    ['Unpaid / Partial Invoices Count', report.unpaidInvoiceCount],
  ]

  let totalFee = 0
  let totalPaid = 0
  let totalRemaining = 0

  const paymentRows: XlsxCellInput[][] = report.payments.map((p) => {
    const fee = convertValue(p.amount, p.currency, cur, rate)
    const paid = convertValue(p.paidAmount, p.currency, cur, rate)
    const rem = convertValue(p.remaining, p.currency, cur, rate)
    totalFee += fee
    totalPaid += paid
    totalRemaining += rem

    return [
      p.receiptNumber || '—',
      p.studentCode || '—',
      p.studentName,
      p.className || 'Unassigned',
      p.period,
      { value: fee, style: mStyle },
      { value: paid, style: mStyle },
      { value: rem, style: mStyle },
      p.status.toUpperCase(),
      p.paymentMethod,
      p.paidAt ? p.paidAt.slice(0, 10) : '—',
      p.dueDate || '—',
      p.referenceNo || '',
      p.note || '',
    ]
  })

  if (report.payments.length > 0) {
    const lastDataRow = report.payments.length + 1
    paymentRows.push([
      { value: 'TOTAL', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: `${report.payments.length} invoice(s)`, style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { formula: `SUM(F2:F${lastDataRow})`, value: Number(totalFee.toFixed(2)), style: tStyle },
      { formula: `SUM(G2:G${lastDataRow})`, value: Number(totalPaid.toFixed(2)), style: tStyle },
      { formula: `SUM(H2:H${lastDataRow})`, value: Number(totalRemaining.toFixed(2)), style: tStyle },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
    ])
  }

  let classTotalCount = 0
  let classTotalCollected = 0
  let classTotalOutstanding = 0
  const byClassRows: XlsxCellInput[][] = report.revenueByClass.map((c) => {
    const col = convertValue(c.collected, 'USD', cur, rate)
    const out = convertValue(c.outstanding, 'USD', cur, rate)
    const expected = col + out
    const pct = expected > 0 ? col / expected : (c.count > 0 && out === 0 ? 1 : 0)
    classTotalCount += c.count
    classTotalCollected += col
    classTotalOutstanding += out
    return [
      c.className,
      c.count,
      { value: col, style: mStyle },
      { value: out, style: mStyle },
      { value: Number(pct.toFixed(4)), style: 'percent' },
    ]
  })

  if (report.revenueByClass.length > 0) {
    const lastRow = report.revenueByClass.length + 1
    byClassRows.push([
      { value: 'TOTAL', style: 'totalText' },
      { formula: `SUM(B2:B${lastRow})`, value: classTotalCount, style: 'totalInt' },
      { formula: `SUM(C2:C${lastRow})`, value: Number(classTotalCollected.toFixed(2)), style: tStyle },
      { formula: `SUM(D2:D${lastRow})`, value: Number(classTotalOutstanding.toFixed(2)), style: tStyle },
      { value: '', style: 'totalText' },
    ])
  }

  let monthTotalExpected = 0
  let monthTotalCollected = 0
  let monthTotalRemaining = 0
  const byMonthRows: XlsxCellInput[][] = report.revenueByMonth.map((m) => {
    const exp = convertValue(m.expected, 'USD', cur, rate)
    const col = convertValue(m.collected, 'USD', cur, rate)
    const rem = Math.max(0, Number((exp - col).toFixed(2)))
    const pct = exp > 0 ? Math.min(1, col / exp) : 0
    monthTotalExpected += exp
    monthTotalCollected += col
    monthTotalRemaining += rem
    return [
      m.month,
      { value: exp, style: mStyle },
      { value: col, style: mStyle },
      { value: rem, style: mStyle },
      { value: Number(pct.toFixed(4)), style: 'percent' },
    ]
  })

  if (report.revenueByMonth.length > 0) {
    const lastRow = report.revenueByMonth.length + 1
    byMonthRows.push([
      { value: 'TOTAL', style: 'totalText' },
      { formula: `SUM(B2:B${lastRow})`, value: Number(monthTotalExpected.toFixed(2)), style: tStyle },
      { formula: `SUM(C2:C${lastRow})`, value: Number(monthTotalCollected.toFixed(2)), style: tStyle },
      { formula: `SUM(D2:D${lastRow})`, value: Number(monthTotalRemaining.toFixed(2)), style: tStyle },
      { value: '', style: 'totalText' },
    ])
  }

  const bytes = buildXlsxWorkbook([
    {
      name: 'Summary',
      headers: ['Metric', 'Value'],
      rows: summaryRows,
      colWidths: [34, 30],
      freezeHeader: true,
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
        'Due Date',
        'Reference #',
        'Note',
      ],
      rows: paymentRows,
      colWidths: [20, 16, 26, 24, 11, 14, 14, 15, 12, 16, 14, 14, 18, 28],
      freezeHeader: true,
      autoFilter: report.payments.length > 0,
    },
    {
      name: 'By Class',
      headers: ['Class', 'Invoices', `Collected (${cur})`, `Outstanding (${cur})`, 'Collection Rate'],
      rows: byClassRows,
      colWidths: [28, 12, 16, 18, 16],
      freezeHeader: true,
      autoFilter: report.revenueByClass.length > 0,
    },
    {
      name: 'By Month',
      headers: ['Month', `Expected (${cur})`, `Collected (${cur})`, `Remaining (${cur})`, 'Collection Rate'],
      rows: byMonthRows,
      colWidths: [14, 16, 16, 16, 16],
      freezeHeader: true,
      autoFilter: report.revenueByMonth.length > 0,
    },
  ])

  const filename = `financial-report-${report.from}-to-${report.to}.xlsx`
  triggerBlobDownload(
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename,
  )
}

export function downloadPaymentsMonthXlsx(
  monthData: PaymentsMonthDTO,
  opts: {
    displayCurrency: AppCurrency
    exchangeRateKhr: number
  },
) {
  const cur = opts.displayCurrency
  const rate = opts.exchangeRateKhr
  const mStyle = moneyStyle(cur)
  const tStyle = totalMoneyStyle(cur)

  let sumFee = 0
  let sumPaid = 0
  let sumRemaining = 0

  const rows: XlsxCellInput[][] = monthData.items.map((item) => {
    const fee = convertValue(item.amount, item.currency, cur, rate)
    const paid = convertValue(item.paidAmount, item.currency, cur, rate)
    const rem = convertValue(item.remaining, item.currency, cur, rate)
    sumFee += fee
    sumPaid += paid
    sumRemaining += rem

    return [
      item.studentCode || '—',
      item.fullName,
      item.classes.length > 0 ? item.classes.map(formatClassDisplayName).join(', ') : 'Unassigned',
      item.contact || '—',
      { value: fee, style: mStyle },
      { value: paid, style: mStyle },
      { value: rem, style: mStyle },
      item.status.toUpperCase(),
      item.paymentMethod,
      item.referenceNo || '',
      item.paidAt ? item.paidAt.slice(0, 10) : '—',
      item.dueDate || '—',
      item.latestReceiptNumber || '—',
      item.note || '',
    ]
  })

  if (monthData.items.length > 0) {
    const lastRow = monthData.items.length + 1
    rows.push([
      { value: 'TOTAL', style: 'totalText' },
      { value: `${monthData.items.length} student(s)`, style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { formula: `SUM(E2:E${lastRow})`, value: Number(sumFee.toFixed(2)), style: tStyle },
      { formula: `SUM(F2:F${lastRow})`, value: Number(sumPaid.toFixed(2)), style: tStyle },
      { formula: `SUM(G2:G${lastRow})`, value: Number(sumRemaining.toFixed(2)), style: tStyle },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
      { value: '', style: 'totalText' },
    ])
  }

  const bytes = buildXlsxWorkbook([
    {
      name: `Payments ${monthData.month}`,
      headers: [
        'Student ID',
        'Student Name',
        'Classes',
        'Contact',
        `Fee (${cur})`,
        `Paid (${cur})`,
        `Remaining (${cur})`,
        'Status',
        'Method',
        'Reference #',
        'Paid Date',
        'Due Date',
        'Receipt #',
        'Note',
      ],
      rows,
      colWidths: [16, 24, 24, 18, 14, 14, 15, 12, 14, 18, 13, 13, 18, 24],
      freezeHeader: true,
      autoFilter: monthData.items.length > 0,
    },
  ])

  triggerBlobDownload(
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    `payments-${monthData.month}.xlsx`,
  )
}

export function downloadStudentsXlsx(
  students: StudentDTO[],
  opts: {
    displayCurrency: AppCurrency
    exchangeRateKhr: number
  },
) {
  const cur = opts.displayCurrency
  const rate = opts.exchangeRateKhr
  const mStyle = moneyStyle(cur)

  const rows: XlsxCellInput[][] = students.map((stu) => {
    const srcCur = stu.classes[0]?.currency || 'USD'
    const fee = stu.is_free_tuition ? 0 : convertValue(stu.effectiveMonthlyFee, srcCur, cur, rate)
    return [
      stu.student_code || '—',
      stu.full_name,
      stu.gender || '—',
      stu.classes.length > 0 ? stu.classes.map(formatClassDisplayName).join(', ') : 'Unassigned',
      { value: fee, style: mStyle },
      stu.is_free_tuition ? 'Yes' : 'No',
      stu.contact || '—',
      stu.parent_phone || '—',
      stu.linkedUser?.username ? `@${stu.linkedUser.username}` : (stu.linkedUser?.name || '—'),
      stu.active ? 'Active' : 'Inactive',
      stu.enrollment_date || '—',
      stu.notes || '',
    ]
  })

  const bytes = buildXlsxWorkbook([
    {
      name: 'Students',
      headers: [
        'Student ID',
        'Full Name',
        'Gender',
        'Classes',
        `Monthly Fee (${cur})`,
        'Free Tuition',
        'Contact',
        'Parent Phone',
        'Telegram',
        'Status',
        'Enrollment Date',
        'Notes',
      ],
      rows,
      colWidths: [16, 24, 10, 26, 16, 12, 18, 18, 18, 11, 15, 26],
      freezeHeader: true,
      autoFilter: students.length > 0,
    },
  ])

  triggerBlobDownload(
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    `students-roster-${new Date().toISOString().slice(0, 10)}.xlsx`,
  )
}
