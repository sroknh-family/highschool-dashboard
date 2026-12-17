import { computeBackupChecksum, verifyBackupPayload } from '#shared/utils/backupIntegrity'
import { buildPdfFromJpegPages } from '#shared/utils/pdfBuilder'
import {
  calculateEffectiveTuition,
  computeDueDate,
  formatReceiptNumber,
  formatStudentCode,
  getLastNMonths,
  isPaymentOverdue,
} from '#shared/utils/tuition'
import { buildXlsxWorkbook } from '#shared/utils/xlsxExport'
import { describe, expect, it } from 'vitest'

describe('tuition and export utilities', () => {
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

  it('builds a valid OOXML .xlsx zip archive preserving Khmer UTF-8 strings, formulas, styles, freeze panes, and strips illegal XML chars', () => {
    const dirtyNote = `Note${String.fromCharCode(0, 11, 31)}Clean`
    const bytes = buildXlsxWorkbook([
      {
        name: 'Payments',
        headers: ['Student', 'Fee'],
        freezeHeader: true,
        autoFilter: true,
        rows: [
          ['សុខា តារា', { value: 80, style: 'usd' }],
          [{ value: 'TOTAL', style: 'totalText' }, { formula: 'SUM(B2:B2)', value: 80, style: 'totalUsd' }],
          [dirtyNote, { value: 0.95, style: 'percent' }],
        ],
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
    expect(text).toContain('state="frozen"')
    expect(text).toContain('<autoFilter ref="A1:B4"/>')
    expect(text).toContain('<f>SUM(B2:B2)</f><v>80</v>')
    expect(text).toContain('NoteClean')
    const sheetXml = text.slice(text.indexOf('<worksheet'), text.indexOf('</worksheet>') + '</worksheet>'.length)
    expect(sheetXml).not.toContain(String.fromCharCode(0))
    expect(sheetXml).not.toContain(String.fromCharCode(11))
    expect(sheetXml).not.toContain(String.fromCharCode(31))
  })

  it('assembles a valid PDF 1.4 binary document from JPEG page bytes with /Info metadata', () => {
    const fakeJpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0xFF, 0xD9])
    const pdf = buildPdfFromJpegPages([{
      jpegBytes: fakeJpeg,
      widthPx: 1190,
      heightPx: 1684,
    }], {
      title: 'Receipt RCP-202612-0001 (Verified)',
      author: 'Class Manager',
    })

    const text = new TextDecoder().decode(pdf)
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('/Type /Catalog')
    expect(text).toContain('/Filter /DCTDecode')
    expect(text).toContain('/Info ')
    expect(text).toContain('/Title (Receipt RCP-202612-0001 \\(Verified\\))')
    expect(text).toContain('xref')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
  })

  it('computes and verifies SHA-256 backup checksums and catches tampering', async () => {
    const tables = {
      students: [{ id: 's1', full_name: 'Dara' }],
      payments: [{ id: 'p1', amount: 25, status: 'paid' }],
    }
    const sha256 = await computeBackupChecksum(tables)
    expect(sha256).toMatch(/^[0-9a-f]{64}$/)

    const validBackup = {
      exportedAt: '2026-12-15T00:00:00Z',
      version: 2,
      manifest: {
        schemaVersion: 2,
        exportedAt: '2026-12-15T00:00:00Z',
        tableCounts: { students: 1, payments: 1 },
        totalRows: 2,
        sha256,
      },
      tables,
    }

    const okResult = await verifyBackupPayload(validBackup)
    expect(okResult.valid).toBe(true)
    expect(okResult.checksumMatch).toBe(true)
    expect(okResult.totalRows).toBe(2)

    const tampered = {
      ...validBackup,
      tables: {
        students: [{ id: 's1', full_name: 'Hacked' }],
        payments: [{ id: 'p1', amount: 25, status: 'paid' }],
      },
    }
    const badResult = await verifyBackupPayload(tampered)
    expect(badResult.valid).toBe(false)
    expect(badResult.checksumMatch).toBe(false)
  })
})
