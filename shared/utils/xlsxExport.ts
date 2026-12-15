export type XlsxCellValue = string | number | boolean | null | undefined
export type XlsxCellStyle = 'default' | 'header' | 'usd' | 'khr' | 'percent' | 'totalText' | 'totalUsd' | 'totalKhr' | 'totalInt'

export interface XlsxRichCell {
  value?: XlsxCellValue
  style?: XlsxCellStyle
  formula?: string
}

export type XlsxCellInput = XlsxCellValue | XlsxRichCell

export interface XlsxSheetInput {
  name: string
  headers: string[]
  rows: XlsxCellInput[][]
  colWidths?: number[]
  freezeHeader?: boolean
  autoFilter?: boolean
}

const STYLE_INDEX: Record<XlsxCellStyle, number> = {
  default: 0,
  header: 1,
  usd: 2,
  khr: 3,
  percent: 4,
  totalText: 5,
  totalUsd: 6,
  totalKhr: 7,
  totalInt: 8,
}

const encoder = new TextEncoder()

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xFF]! ^ (crc >>> 8)
  }
  return (crc ^ 0xFFFFFFFF) >>> 0
}

/** Strip illegal XML 1.0 control characters so Excel never flags corrupted strings. */
function stripXmlControlChars(raw: string): string {
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    const allowed = code === 0x09
      || code === 0x0A
      || code === 0x0D
      || (code >= 0x20 && code !== 0xFFFE && code !== 0xFFFF)
    if (allowed)
      out += raw[i]!
  }
  return out
}

function escapeXml(raw: string): string {
  return stripXmlControlChars(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function colLetter(colIndex: number): string {
  let n = colIndex + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function sanitizeSheetName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').trim().slice(0, 31)
  return cleaned || fallback
}

function isRichCell(cell: XlsxCellInput): cell is XlsxRichCell {
  return Boolean(cell && typeof cell === 'object')
}

function renderCellXml(ref: string, input: XlsxCellInput, defaultStyle: XlsxCellStyle = 'default'): string {
  const rich = isRichCell(input) ? input : { value: input }
  const styleId = STYLE_INDEX[rich.style ?? defaultStyle] ?? 0
  const styleAttr = styleId > 0 ? ` s="${styleId}"` : ''

  if (rich.formula && rich.formula.trim()) {
    const cleanFormula = escapeXml(rich.formula.trim().replace(/^=/, ''))
    const cachedVal = typeof rich.value === 'number' && Number.isFinite(rich.value)
      ? `<v>${rich.value}</v>`
      : ''
    return `<c r="${ref}"${styleAttr}><f>${cleanFormula}</f>${cachedVal}</c>`
  }

  const value = rich.value
  if (value === null || value === undefined || value === '') {
    return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t></t></is></c>`
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}"${styleAttr}><v>${value}</v></c>`
  }
  if (typeof value === 'boolean') {
    return `<c r="${ref}"${styleAttr} t="b"><v>${value ? 1 : 0}</v></c>`
  }
  return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`
}

function buildWorksheetXml(sheet: XlsxSheetInput): string {
  const colsCount = Math.max(sheet.headers.length, ...sheet.rows.map(r => r.length), 1)
  const colsXml = Array.from({ length: colsCount }, (_, i) => {
    const width = sheet.colWidths?.[i] ?? 18
    return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`
  }).join('')

  const rowXmlParts: string[] = []
  const hasHeaders = sheet.headers.length > 0

  if (hasHeaders) {
    const headerCells = sheet.headers
      .map((h, colIdx) => renderCellXml(`${colLetter(colIdx)}1`, h, 'header'))
      .join('')
    rowXmlParts.push(`<row r="1" ht="24" customHeight="1">${headerCells}</row>`)
  }

  const startRow = hasHeaders ? 2 : 1
  sheet.rows.forEach((row, rIdx) => {
    const rowNum = startRow + rIdx
    const cells = row
      .map((cell, colIdx) => renderCellXml(`${colLetter(colIdx)}${rowNum}`, cell, 'default'))
      .join('')
    rowXmlParts.push(`<row r="${rowNum}" ht="19">${cells}</row>`)
  })

  const totalRows = Math.max(1, (hasHeaders ? 1 : 0) + sheet.rows.length)
  const shouldFreeze = sheet.freezeHeader ?? hasHeaders
  const sheetViewsXml = shouldFreeze
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : ''
  const autoFilterXml = sheet.autoFilter && hasHeaders
    ? `<autoFilter ref="A1:${colLetter(colsCount - 1)}${totalRows}"/>`
    : ''

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    sheetViewsXml,
    `<cols>${colsXml}</cols>`,
    `<sheetData>${rowXmlParts.join('')}</sheetData>`,
    autoFilterXml,
    '</worksheet>',
  ].join('')
}

function createZipStore(files: Array<{ path: string, content: Uint8Array }>): Uint8Array {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const nameBytes = encoder.encode(file.path)
    const data = file.content
    const crc = crc32(data)

    const localHeader = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(localHeader.buffer)
    lv.setUint32(0, 0x04034B50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true) // UTF-8 filename flag
    lv.setUint16(8, 0, true) // Store (no compression)
    lv.setUint16(10, 0, true)
    lv.setUint16(12, 0, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    localHeader.set(nameBytes, 30)

    localParts.push(localHeader, data)

    const centralHeader = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(centralHeader.buffer)
    cv.setUint32(0, 0x02014B50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint16(30, 0, true)
    cv.setUint16(32, 0, true)
    cv.setUint16(34, 0, true)
    cv.setUint16(36, 0, true)
    cv.setUint32(38, 0, true)
    cv.setUint32(42, offset, true)
    centralHeader.set(nameBytes, 46)

    centralParts.push(centralHeader)
    offset += localHeader.length + data.length
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054B50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const totalSize = offset + centralSize + eocd.length
  const out = new Uint8Array(totalSize)
  let cursor = 0
  for (const part of localParts) {
    out.set(part, cursor)
    cursor += part.length
  }
  for (const part of centralParts) {
    out.set(part, cursor)
    cursor += part.length
  }
  out.set(eocd, cursor)
  return out
}

/**
 * Build a minimal, standards-compliant OOXML (.xlsx) workbook with zero runtime dependencies.
 * Works identically in browser and Node/Vitest environments and preserves Khmer/English UTF-8 text.
 */
export function buildXlsxWorkbook(sheets: XlsxSheetInput[]): Uint8Array {
  const safeSheets = sheets.length > 0
    ? sheets
    : [{ name: 'Sheet1', headers: [], rows: [] }]

  const usedNames = new Set<string>()
  const normalizedSheets = safeSheets.map((sheet, idx) => {
    let base = sanitizeSheetName(sheet.name, `Sheet${idx + 1}`)
    while (usedNames.has(base)) {
      base = sanitizeSheetName(`${base.slice(0, 27)}_${idx + 1}`, `Sheet${idx + 1}`)
    }
    usedNames.add(base)
    return { ...sheet, name: base }
  })

  const sheetOverrides = normalizedSheets.map((_, i) =>
    `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('')

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    sheetOverrides,
    '</Types>',
  ].join('')

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('')

  const workbookSheetsXml = normalizedSheets.map((s, i) =>
    `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
  ).join('')

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<sheets>${workbookSheetsXml}</sheets>`,
    '</workbook>',
  ].join('')

  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...normalizedSheets.map((_, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    ),
    `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    '</Relationships>',
  ].join('')

  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<numFmts count="2">',
    '<numFmt numFmtId="164" formatCode="$#,##0.00"/>',
    '<numFmt numFmtId="165" formatCode="#,##0&quot; ៛&quot;"/>',
    '</numFmts>',
    '<fonts count="3">',
    '<font><sz val="11"/><name val="Calibri"/></font>',
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>',
    '</fonts>',
    '<fills count="4">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>',
    '</fills>',
    '<borders count="2">',
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left/><right/><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="double"><color rgb="FF1E3A5F"/></bottom><diagonal/></border>',
    '</borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="9">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>',
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>',
    '<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>',
    '<xf numFmtId="165" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>',
    '<xf numFmtId="3" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>',
    '</cellXfs>',
    '</styleSheet>',
  ].join('')

  const files: Array<{ path: string, content: Uint8Array }> = [
    { path: '[Content_Types].xml', content: encoder.encode(contentTypesXml) },
    { path: '_rels/.rels', content: encoder.encode(rootRelsXml) },
    { path: 'xl/workbook.xml', content: encoder.encode(workbookXml) },
    { path: 'xl/_rels/workbook.xml.rels', content: encoder.encode(workbookRelsXml) },
    { path: 'xl/styles.xml', content: encoder.encode(stylesXml) },
    ...normalizedSheets.map((s, i) => ({
      path: `xl/worksheets/sheet${i + 1}.xml`,
      content: encoder.encode(buildWorksheetXml(s)),
    })),
  ]

  return createZipStore(files)
}
