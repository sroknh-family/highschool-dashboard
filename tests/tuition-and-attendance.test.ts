import { buildPdfFromJpegPages } from '#shared/utils/pdfBuilder'
import {
  calculateAttendanceStats,
  calculateEffectiveTuition,
  computeDueDate,
  formatReceiptNumber,
  formatStudentCode,
  getLastNMonths,
  isPaymentOverdue,
} from '#shared/utils/tuition'
import { buildXlsxWorkbook } from '#shared/utils/xlsxExport'
import { describe, expect, it } from 'vitest'

describe('tuition, attendance, and export utilities', () => {
  it('computes effective tuition with custom overrides, discounts, adjustments, and free waivers', () => {
    expect(calculateEffectiveTuition({
      classPrice: 80,
      customFeeOverride: null,
      discountAmount: 10,
      adjustmentAmount: 5,
      isFreeTuition: false,
    })).toEqual({
      baseAmount: 80,
      discountAmount: 10,
      adjustmentAmount: 5,
      netAmount: 75,
      waived: false,
    })

    expect(calculateEffectiveTuition({
      classPrice: 80,
      customFeeOverride: 50,
      discountAmount: 10,
      isFreeTuition: false,
    })).toEqual({
      baseAmount: 50,
      discountAmount: 10,
      adjustmentAmount: 0,
      netAmount: 40,
      waived: false,
    })

    expect(calculateEffectiveTuition({
      classPrice: 80,
      customFeeOverride: 50,
      discountAmount: 10,
      isFreeTuition: true,
    })).toEqual({
      baseAmount: 50,
      discountAmount: 10,
      adjustmentAmount: 0,
      netAmount: 0,
      waived: true,
    })
  })

  it('computes due dates, overdue flags, student codes, receipt numbers, and rolling months', () => {
    expect(computeDueDate('2026-12', 5)).toBe('2026-12-05')
    expect(computeDueDate('2026-02', 31)).toBe('2026-02-28')
    expect(computeDueDate('2026-02', 0)).toBe('2026-02-01')

    expect(isPaymentOverdue('unpaid', '2026-12-05', '2026-12-10')).toBe(true)
    expect(isPaymentOverdue('partial', '2026-12-05', '2026-12-05')).toBe(false)
    expect(isPaymentOverdue('paid', '2026-12-05', '2026-12-10')).toBe(false)
    expect(isPaymentOverdue('waived', '2026-12-05', '2026-12-10')).toBe(false)

    expect(formatStudentCode(2026, 7)).toBe('STU-2026-0007')
    expect(formatReceiptNumber('2026-12', 14)).toBe('RCP-202612-0014')
    expect(getLastNMonths('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02'])
  })

  it('computes attendance stats accurately', () => {
    expect(calculateAttendanceStats([])).toEqual({
      present: 0,
      late: 0,
      absent: 0,
      total: 0,
      rate: 0,
    })

    expect(calculateAttendanceStats([
      { status: 'present' },
      { status: 'present' },
      { status: 'late' },
      { status: 'absent' },
    ])).toEqual({
      present: 2,
      late: 1,
      absent: 1,
      total: 4,
      rate: 75,
    })
  })

  it('builds a valid OOXML .xlsx zip archive preserving Khmer UTF-8 strings', () => {
    const bytes = buildXlsxWorkbook([
      {
        name: 'Payments',
        headers: ['Student', 'Fee'],
        rows: [['សុខា តារា', 80]],
      },
    ])

    // ZIP local file header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4B)
    expect(bytes[2]).toBe(0x03)
    expect(bytes[3]).toBe(0x04)

    const text = new TextDecoder().decode(bytes)
    expect(text).toContain('[Content_Types].xml')
    expect(text).toContain('xl/workbook.xml')
    expect(text).toContain('xl/worksheets/sheet1.xml')
    expect(text).toContain('សុខា តារា')
  })

  it('assembles a valid PDF 1.4 binary document from JPEG page bytes', () => {
    const fakeJpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0xFF, 0xD9])
    const pdf = buildPdfFromJpegPages([{
      jpegBytes: fakeJpeg,
      widthPx: 1190,
      heightPx: 1684,
    }])

    const text = new TextDecoder().decode(pdf)
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('/Type /Catalog')
    expect(text).toContain('/Filter /DCTDecode')
    expect(text).toContain('xref')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
  })
})
