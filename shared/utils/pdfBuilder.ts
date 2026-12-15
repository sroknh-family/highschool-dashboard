export interface PdfJpegPageInput {
  jpegBytes: Uint8Array
  widthPx: number
  heightPx: number
  pageWidthPt?: number
  pageHeightPt?: number
}

export interface PdfDocumentMeta {
  title?: string
  author?: string
  creator?: string
}

const encoder = new TextEncoder()

function escapePdfString(raw: string): string {
  // Strip non-ASCII chars for PDFWinAnsi Info metadata and escape parens/backslashes
  let ascii = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    if (code >= 0x20 && code <= 0x7E)
      ascii += raw[i]!
  }
  return ascii
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .slice(0, 120)
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

/**
 * Assemble a valid PDF 1.4 document from one or more JPEG-encoded pages.
 * Zero external dependencies and safe in both browser and Node/Vitest.
 */
export function buildPdfFromJpegPages(pages: PdfJpegPageInput[], meta?: PdfDocumentMeta): Uint8Array {
  const safePages = pages.length > 0
    ? pages
    : [{ jpegBytes: new Uint8Array(0), widthPx: 595, heightPx: 842 }]

  const chunks: Uint8Array[] = []
  const offsets: number[] = [0]
  let currentOffset = 0

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes)
    currentOffset += bytes.length
  }

  const pushText = (text: string) => {
    pushBytes(encoder.encode(text))
  }

  pushText('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n')

  // Object 1: Catalog, Object 2: Pages
  // Each page uses 3 objects: Page, Content stream, Image XObject
  const pageObjIds: number[] = []
  let nextObjId = 3
  const pageDescriptors = safePages.map((p) => {
    const pageId = nextObjId++
    const contentId = nextObjId++
    const imageId = nextObjId++
    pageObjIds.push(pageId)
    return { ...p, pageId, contentId, imageId }
  })

  // 1: Catalog
  offsets[1] = currentOffset
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  // 2: Pages
  offsets[2] = currentOffset
  pushText(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>\nendobj\n`)

  for (const p of pageDescriptors) {
    const pageWidth = p.pageWidthPt ?? 595.28
    const pageHeight = p.pageHeightPt ?? 841.89
    const imgName = `/Im${p.imageId}`
    const streamText = `q\n${pageWidth.toFixed(2)} 0 0 ${pageHeight.toFixed(2)} 0 0 cm\n${imgName} Do\nQ\n`
    const streamBytes = encoder.encode(streamText)

    // Page object
    offsets[p.pageId] = currentOffset
    pushText(
      `${p.pageId} 0 obj\n`
      + `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] `
      + `/Resources << /XObject << ${imgName} ${p.imageId} 0 R >> >> `
      + `/Contents ${p.contentId} 0 R >>\nendobj\n`,
    )

    // Content stream
    offsets[p.contentId] = currentOffset
    pushText(`${p.contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`)
    pushBytes(streamBytes)
    pushText('\nendstream\nendobj\n')

    // Image XObject
    offsets[p.imageId] = currentOffset
    pushText(
      `${p.imageId} 0 obj\n`
      + `<< /Type /XObject /Subtype /Image /Width ${Math.max(1, Math.trunc(p.widthPx))} /Height ${Math.max(1, Math.trunc(p.heightPx))} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`,
    )
    pushBytes(p.jpegBytes)
    pushText('\nendstream\nendobj\n')
  }

  let infoObjId: number | null = null
  if (meta && (meta.title || meta.author || meta.creator)) {
    infoObjId = nextObjId++
    offsets[infoObjId] = currentOffset
    const entries: string[] = []
    if (meta.title)
      entries.push(`/Title (${escapePdfString(meta.title)})`)
    if (meta.author)
      entries.push(`/Author (${escapePdfString(meta.author)})`)
    if (meta.creator)
      entries.push(`/Creator (${escapePdfString(meta.creator)})`)
    pushText(`${infoObjId} 0 obj\n<< ${entries.join(' ')} >>\nendobj\n`)
  }

  const xrefOffset = currentOffset
  const totalObjects = nextObjId
  pushText(`xref\n0 ${totalObjects}\n`)
  pushText('0000000000 65535 f \n')
  for (let i = 1; i < totalObjects; i++) {
    const off = offsets[i] ?? 0
    pushText(`${String(off).padStart(10, '0')} 00000 n \n`)
  }

  const infoRef = infoObjId ? ` /Info ${infoObjId} 0 R` : ''
  pushText(`trailer\n<< /Size ${totalObjects} /Root 1 0 R${infoRef} >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  return concatChunks(chunks)
}
