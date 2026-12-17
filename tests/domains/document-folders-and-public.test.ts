import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import {
  createDocumentFolder,
  deleteDocumentFolder,
  listDocumentFolders,
  updateDocumentFolder,
} from '../../server/services/documentFolders.service'
import {
  createDocumentDownloadUrl,
  listDocuments,
  uploadDocument,
} from '../../server/services/documents.service'

vi.mock('h3', () => ({
  createError: (input: { statusCode?: number, message?: string }) => {
    const err = new Error(input.message || 'Error') as Error & { statusCode?: number }
    err.statusCode = input.statusCode ?? 500
    return err
  },
}))

type TableName = 'document_folders' | 'documents' | 'classes'

interface FolderDbOptions {
  missing0011Schema?: boolean
  seed?: Partial<Record<TableName, Array<Record<string, any>>>>
}

function createFolderMockSupabase(opts: FolderDbOptions = {}) {
  const db: Record<TableName, Array<Record<string, any>>> = {
    document_folders: opts.seed?.document_folders ? [...opts.seed.document_folders] : [],
    documents: opts.seed?.documents ? [...opts.seed.documents] : [],
    classes: opts.seed?.classes ? [...opts.seed.classes] : [],
  }

  class MockQueryBuilder implements PromiseLike<{ data: any, count: number | null, error: any }> {
    private table: TableName
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    private payload: any = null
    private selectExpr = ''
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private orders: Array<{ col: string, ascending: boolean }> = []
    private singleMode: 'none' | 'single' | 'maybeSingle' = 'none'

    constructor(table: TableName) {
      this.table = table
    }

    select(expr?: string) {
      this.selectExpr = expr || ''
      return this
    }

    insert(rows: Record<string, any> | Array<Record<string, any>>) {
      this.op = 'insert'
      this.payload = Array.isArray(rows) ? rows : [rows]
      return this
    }

    update(fields: Record<string, any>) {
      this.op = 'update'
      this.payload = fields
      return this
    }

    delete() {
      this.op = 'delete'
      return this
    }

    eq(col: string, val: unknown) {
      this.filters.push(row => row[col] === val)
      return this
    }

    in(col: string, vals: unknown[]) {
      const set = new Set(vals)
      this.filters.push(row => set.has(row[col]))
      return this
    }

    order(col: string, orderOpts: { ascending?: boolean } = {}) {
      this.orders.push({ col, ascending: orderOpts.ascending ?? true })
      return this
    }

    single() {
      this.singleMode = 'single'
      return this.execute()
    }

    maybeSingle() {
      this.singleMode = 'maybeSingle'
      return this.execute()
    }

    then<TResult1 = any, TResult2 = never>(
      onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return this.execute().then(onfulfilled, onrejected)
    }

    private execute(): Promise<{ data: any, count: number | null, error: any }> {
      if (opts.missing0011Schema) {
        if (this.table === 'document_folders') {
          return Promise.resolve({
            data: null,
            count: null,
            error: { code: '42P01', message: 'relation "public.document_folders" does not exist' },
          })
        }
        if (this.table === 'documents') {
          const has0011Select = /\b(?:folder_id|is_public)\b/.test(this.selectExpr)
          const has0011Insert = this.op === 'insert'
            && (this.payload as Array<Record<string, any>>).some(r => 'folder_id' in r || 'is_public' in r)
          const has0011Update = this.op === 'update'
            && this.payload
            && ('folder_id' in this.payload || 'is_public' in this.payload)
          if (has0011Select || has0011Insert || has0011Update) {
            return Promise.resolve({
              data: null,
              count: null,
              error: { code: '42703', message: 'column documents.folder_id does not exist' },
            })
          }
        }
      }

      const rows = db[this.table]
      const matches = (row: Record<string, any>) => this.filters.every(fn => fn(row))
      const now = new Date().toISOString()

      if (this.op === 'insert') {
        const inserted = (this.payload as Array<Record<string, any>>).map((item) => {
          const rec = {
            id: item.id ?? crypto.randomUUID(),
            created_at: item.created_at ?? now,
            updated_at: item.updated_at ?? now,
            ...item,
          }
          rows.push(rec)
          return { ...rec }
        })
        if (this.singleMode !== 'none')
          return Promise.resolve({ data: inserted[0] ?? null, count: null, error: null })
        return Promise.resolve({ data: inserted, count: inserted.length, error: null })
      }

      if (this.op === 'update') {
        const updated: Array<Record<string, any>> = []
        for (let i = 0; i < rows.length; i++) {
          if (matches(rows[i]!)) {
            rows[i] = { ...rows[i], ...this.payload }
            updated.push({ ...rows[i] })
          }
        }
        if (this.singleMode !== 'none')
          return Promise.resolve({ data: updated[0] ?? null, count: updated.length, error: null })
        return Promise.resolve({ data: updated, count: updated.length, error: null })
      }

      if (this.op === 'delete') {
        const kept: Array<Record<string, any>> = []
        const removed: Array<Record<string, any>> = []
        for (const row of rows) {
          if (matches(row))
            removed.push({ ...row })
          else
            kept.push(row)
        }
        db[this.table] = kept
        return Promise.resolve({ data: removed, count: removed.length, error: null })
      }

      const matched = rows.filter(matches).map(r => ({ ...r }))
      for (let i = this.orders.length - 1; i >= 0; i--) {
        const ord = this.orders[i]!
        matched.sort((a, b) => {
          const av = a[ord.col] ?? ''
          const bv = b[ord.col] ?? ''
          return ord.ascending
            ? String(av).localeCompare(String(bv))
            : String(bv).localeCompare(String(av))
        })
      }

      if (this.singleMode !== 'none')
        return Promise.resolve({ data: matched[0] ?? null, count: matched.length, error: null })
      return Promise.resolve({ data: matched, count: matched.length, error: null })
    }
  }

  const client = {
    from: (table: TableName) => new MockQueryBuilder(table),
    storage: {
      from: () => ({
        upload: async () => ({ data: {}, error: null }),
        remove: async () => ({ data: [], error: null }),
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://signed.local/${encodeURIComponent(path)}` },
          error: null,
        }),
      }),
    },
  } as unknown as SupabaseClient

  return { client, db }
}

describe('nested document folders & public library access', () => {
  it('supports nested folders (root -> child -> grandchild), cycle prevention, cascade visibility, and safe delete', async () => {
    const teacherId = crypto.randomUUID()
    const { client, db } = createFolderMockSupabase()

    const rootFolder = await createDocumentFolder(client, {
      name: 'Grade 9 Mathematics',
      grade: 'Grade 9',
      academic_year: '2026-2027',
      is_public: false,
    }, teacherId)

    const childFolder = await createDocumentFolder(client, {
      name: 'Chapter 1: Algebra',
      parent_id: rootFolder.id,
      grade: 'Grade 9',
      academic_year: '2026-2027',
      is_public: false,
    }, teacherId)

    const grandchildFolder = await createDocumentFolder(client, {
      name: 'Practice Worksheets',
      parent_id: childFolder.id,
      grade: 'Grade 9',
      academic_year: '2026-2027',
      is_public: false,
    }, teacherId)

    const docInChild = await uploadDocument(client, {
      filename: 'algebra-notes.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([1, 2, 3]),
      title: 'Algebra Notes',
      description: null,
      category: 'notes',
      grade: 'Grade 9',
      academicYear: '2026-2027',
      folderId: childFolder.id,
      isPublic: false,
      uploadedBy: teacherId,
    })

    const docInGrandchild = await uploadDocument(client, {
      filename: 'practice-1.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([4, 5, 6]),
      title: 'Practice Sheet 1',
      description: null,
      category: 'homework',
      grade: 'Grade 9',
      academicYear: '2026-2027',
      folderId: grandchildFolder.id,
      isPublic: false,
      uploadedBy: teacherId,
    })

    const initialFolders = await listDocumentFolders(client)
    expect(initialFolders.find(f => f.id === rootFolder.id)?.subfolderCount).toBe(1)
    expect(initialFolders.find(f => f.id === childFolder.id)?.subfolderCount).toBe(1)
    expect(initialFolders.find(f => f.id === childFolder.id)?.documentCount).toBe(1)
    expect(initialFolders.find(f => f.id === grandchildFolder.id)?.documentCount).toBe(1)

    // Cycle prevention: cannot move root inside itself or inside grandchild
    await expect(updateDocumentFolder(client, rootFolder.id, { parent_id: rootFolder.id }))
      .rejects
      .toThrow(/inside itself/i)
    await expect(updateDocumentFolder(client, rootFolder.id, { parent_id: grandchildFolder.id }))
      .rejects
      .toThrow(/inside itself/i)

    // Cascade visibility: making rootFolder public updates child, grandchild, and docs inside
    await updateDocumentFolder(client, rootFolder.id, {
      is_public: true,
      cascadeVisibility: true,
    })

    const publicFolders = await listDocumentFolders(client, { publicOnly: true })
    expect(publicFolders).toHaveLength(3)
    const publicDocs = await listDocuments(client, { publicOnly: true })
    expect(publicDocs.map(d => d.id)).toEqual(expect.arrayContaining([docInChild.id, docInGrandchild.id]))

    // Toggle back to private with cascade
    await updateDocumentFolder(client, rootFolder.id, {
      is_public: false,
      cascadeVisibility: true,
    })
    expect(await listDocumentFolders(client, { publicOnly: true })).toHaveLength(0)
    expect(await listDocuments(client, { publicOnly: true })).toHaveLength(0)

    // Non-destructive delete: deleting childFolder moves grandchildFolder & docInChild up to rootFolder
    const delRes = await deleteDocumentFolder(client, childFolder.id)
    expect(delRes).toEqual({ ok: true, movedToParentId: rootFolder.id })
    expect(db.document_folders.find(f => f.id === grandchildFolder.id)?.parent_id).toBe(rootFolder.id)
    expect(db.documents.find(d => d.id === docInChild.id)?.folder_id).toBe(rootFolder.id)
    expect(db.documents.find(d => d.id === docInGrandchild.id)?.folder_id).toBe(grandchildFolder.id)
  })

  it('isolates public library from private class details and allows cross-grade access to public documents', async () => {
    const teacherId = crypto.randomUUID()
    const g9ClassId = crypto.randomUUID()
    const g12ClassId = crypto.randomUUID()

    const { client } = createFolderMockSupabase({
      seed: {
        classes: [
          {
            id: g9ClassId,
            subject: 'Mathematic',
            grade: 'Grade 9',
            group_name: 'Group A',
            teacher_name: 'Teacher Dara',
            schedule_time: 'Mon 17:00',
            price: 15,
            currency: 'USD',
          },
          {
            id: g12ClassId,
            subject: 'Chemistry',
            grade: 'Grade 12',
            group_name: 'BacII',
            teacher_name: 'Teacher Dara',
            schedule_time: 'Tue 17:00',
            price: 20,
            currency: 'USD',
          },
        ],
      },
    })

    const publicFolder = await createDocumentFolder(client, {
      name: 'Free Exam Papers',
      grade: 'Grade 9',
      academic_year: '2025-2026',
      is_public: true,
    }, teacherId)

    const privateFolder = await createDocumentFolder(client, {
      name: 'Enrolled Class Solutions',
      grade: 'Grade 9',
      academic_year: '2026-2027',
      class_id: g9ClassId,
      is_public: false,
    }, teacherId)

    const publicDoc = await uploadDocument(client, {
      filename: 'public-exam.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([1]),
      title: 'Public Grade 9 Exam',
      description: null,
      category: 'exam',
      grade: 'Grade 9',
      academicYear: '2025-2026',
      folderId: publicFolder.id,
      isPublic: true,
      uploadedBy: teacherId,
    })

    const privateDoc = await uploadDocument(client, {
      filename: 'private-solution.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([2]),
      title: 'Private Group A Solution',
      description: null,
      category: 'homework',
      grade: 'Grade 9',
      academicYear: '2026-2027',
      classId: g9ClassId,
      folderId: privateFolder.id,
      isPublic: false,
      uploadedBy: teacherId,
    })

    // Public API returns ONLY public folders & public docs, stripping private class details
    const pubFolders = await listDocumentFolders(client, { publicOnly: true })
    expect(pubFolders.map(f => f.id)).toEqual([publicFolder.id])
    expect(pubFolders[0]?.classInfo).toBeNull()

    const pubDocs = await listDocuments(client, { publicOnly: true })
    expect(pubDocs.map(d => d.id)).toEqual([publicDoc.id])
    expect(pubDocs[0]?.classInfo).toBeNull()
    expect(pubDocs[0]?.class_id).toBeNull()

    // Public download succeeds for publicDoc and returns 404 for privateDoc
    await expect(createDocumentDownloadUrl(client, publicDoc.id, { publicOnly: true }))
      .resolves
      .toMatchObject({ title: 'Public Grade 9 Exam' })
    await expect(createDocumentDownloadUrl(client, privateDoc.id, { publicOnly: true }))
      .rejects
      .toMatchObject({ statusCode: 404 })

    // A Grade 12 student CAN access the public Grade 9 folder & doc, but gets 403 for the private Grade 9 doc
    const g12Folders = await listDocumentFolders(client, {
      allowedClassIds: [g12ClassId],
      allowedGrades: ['Grade 12'],
    })
    expect(g12Folders.map(f => f.id)).toEqual([publicFolder.id])

    await expect(createDocumentDownloadUrl(client, publicDoc.id, {
      allowedClassIds: [g12ClassId],
      allowedGrades: ['Grade 12'],
    })).resolves.toMatchObject({ title: 'Public Grade 9 Exam' })

    await expect(createDocumentDownloadUrl(client, privateDoc.id, {
      allowedClassIds: [g12ClassId],
      allowedGrades: ['Grade 12'],
    })).rejects.toMatchObject({ statusCode: 403 })
  })

  it('handles pre-0011 DB gracefully when document_folders table does not exist yet', async () => {
    const { client } = createFolderMockSupabase({ missing0011Schema: true })

    expect(await listDocumentFolders(client)).toEqual([])
    await expect(createDocumentFolder(client, { name: 'Chapter 1', is_public: false }, crypto.randomUUID()))
      .rejects
      .toThrow(/0011_document_folders_and_public\.sql/)

    const doc = await uploadDocument(client, {
      filename: 'notes.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([9]),
      title: 'Fallback Notes',
      description: null,
      category: 'notes',
      grade: 'Grade 9',
      academicYear: '2026-2027',
      folderId: crypto.randomUUID(),
      isPublic: true,
      uploadedBy: crypto.randomUUID(),
    })

    expect(doc.folder_id).toBeNull()
    expect(doc.is_public).toBe(false)
    expect(await listDocuments(client)).toHaveLength(1)
  })
})
