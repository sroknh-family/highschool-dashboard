import { describe, expect, it } from 'vitest'
import { resolveDownloadFilename } from '../../server/utils/documentFilename'

describe('document download filename resolution', () => {
  it('appends missing file extension from storagePath or mimeType', () => {
    expect(
      resolveDownloadFilename(
        'HTML Tags Guide',
        '656ca2c5-57c4-453e-9549-fbd20782e139-html-tags-guide.pdf',
        'application/pdf',
      ),
    ).toBe('HTML Tags Guide.pdf')

    expect(
      resolveDownloadFilename(
        'Worksheet 1',
        'abc123-no-ext',
        'application/pdf',
      ),
    ).toBe('Worksheet 1.pdf')
  })

  it('keeps existing extension case-insensitively and strips unsafe characters', () => {
    expect(
      resolveDownloadFilename(
        'html-tags-guide.pdf',
        '656ca2c5-html-tags-guide.pdf',
        'application/pdf',
      ),
    ).toBe('html-tags-guide.pdf')

    expect(
      resolveDownloadFilename(
        '  Folder/Notes "Final".PDF  ',
        'xyz.pdf',
        'application/pdf',
      ),
    ).toBe('FolderNotes Final.PDF')

    expect(
      resolveDownloadFilename('', 'abc.pdf', 'application/pdf'),
    ).toBe('document.pdf')
  })
})
