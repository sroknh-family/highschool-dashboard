import type { SupabaseClient } from '@supabase/supabase-js'
import {
  formatClassDisplayName,
  getAcademicYearOptions,
  normalizeAcademicYear,
} from '#shared/constants/content'
import { createClassSchema } from '#shared/schemas/classes'
import { describe, expect, it, vi } from 'vitest'
import { createClass, listClasses, updateClass } from '../../server/services/classes.service'
import {
  createDocumentDownloadUrl,
  listDocuments,
  updateDocument,
  uploadDocument,
} from '../../server/services/documents.service'
import { getStudentAccessScopeForUser, updateStudent } from '../../server/services/students.service'

vi.mock('h3', () => ({
  createError: (input: { statusCode?: number, message?: string }) => {
    const err = new Error(input.message || 'Error') as Error & { statusCode?: number }
    err.statusCode = input.statusCode ?? 500
    return err
  },
}))

type TableName = 'app_users' | 'classes' | 'students' | 'documents'

interface MockDbOptions {
  missing0010Columns?: boolean
  seed?: Partial<Record<TableName, Array<Record<string, any>>>>
}

function createGradeYearMockSupabase(opts: MockDbOptions = {}) {
  const db: Record<TableName, Array<Record<string, any>>> = {
    app_users: opts.seed?.app_users ? [...opts.seed.app_users] : [],
    classes: opts.seed?.classes ? [...opts.seed.classes] : [],
    students: opts.seed?.students ? [...opts.seed.students] : [],
    documents: opts.seed?.documents ? [...opts.seed.documents] : [],
  }

  const missingColError = (table: string, col: string) => ({
    code: '42703',
    message: `column ${table}.${col} does not exist`,
  })

  class MockQueryBuilder implements PromiseLike<{ data: any, count: number | null, error: any }> {
    private table: TableName
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    private payload: any = null
    private selectExpr = ''
    private headOnly = false
    private filters: Array<(row: Record<string, any>) => boolean> = []
    private orders: Array<{ col: string, ascending: boolean }> = []
    private singleMode: 'none' | 'single' | 'maybeSingle' = 'none'

    constructor(table: TableName) {
      this.table = table
    }

    select(expr?: string, selectOpts?: { count?: 'exact', head?: boolean }) {
      this.selectExpr = expr || ''
      this.headOnly = Boolean(selectOpts?.head)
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

    private checkMissing0010() {
      if (!opts.missing0010Columns)
        return null

      if (this.table === 'classes') {
        if (/\bgroup_name\b/.test(this.selectExpr))
          return missingColError('classes', 'group_name')
        if (this.op === 'insert') {
          const items = this.payload as Array<Record<string, any>>
          if (items.some(i => 'group_name' in i))
            return missingColError('classes', 'group_name')
        }
        if (this.op === 'update' && this.payload && 'group_name' in this.payload)
          return missingColError('classes', 'group_name')
      }

      if (this.table === 'documents') {
        if (/\b(?:grade|academic_year)\b/.test(this.selectExpr))
          return missingColError('documents', 'grade')
        if (this.op === 'insert') {
          const items = this.payload as Array<Record<string, any>>
          if (items.some(i => 'grade' in i || 'academic_year' in i))
            return missingColError('documents', 'grade')
        }
        if (this.op === 'update' && this.payload && ('grade' in this.payload || 'academic_year' in this.payload))
          return missingColError('documents', 'grade')
      }

      return null
    }

    private execute(): Promise<{ data: any, count: number | null, error: any }> {
      const schemaErr = this.checkMissing0010()
      if (schemaErr) {
        return Promise.resolve({ data: null, count: null, error: schemaErr })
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

      if (this.headOnly)
        return Promise.resolve({ data: null, count: matched.length, error: null })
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

describe('shared academic year & class display helpers', () => {
  it('normalizes academic years and generates descending year options', () => {
    expect(normalizeAcademicYear(' 2026 / 2027 ')).toBe('2026-2027')
    expect(normalizeAcademicYear('2025–2026')).toBe('2025-2026')

    const options = getAcademicYearOptions('2026-2027', ['2020-2021', '2026 / 2027'])
    expect(options[0]).toBe('2027-2028')
    expect(options).toContain('2026-2027')
    expect(options).toContain('2020-2021')
    expect(new Set(options).size).toBe(options.length)
  })

  it('formats class display names cleanly with optional group name', () => {
    expect(formatClassDisplayName({ subject: 'Mathematic', grade: 'Grade 9' })).toBe('Mathematic · Grade 9')
    expect(formatClassDisplayName({
      subject: 'Mathematic',
      grade: 'Grade 9',
      group_name: 'Group A',
    })).toBe('Mathematic · Grade 9 · Group A')
  })

  it('requires Grade 7..12 category when creating a class', () => {
    expect(createClassSchema.safeParse({
      subject: 'Mathematic',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Mon 17:00',
      price: 15,
    }).success).toBe(false)

    expect(createClassSchema.safeParse({
      subject: 'Mathematic',
      grade: null,
      teacher_name: 'Teacher Dara',
      schedule_time: 'Mon 17:00',
      price: 15,
    }).success).toBe(false)

    expect(createClassSchema.safeParse({
      subject: 'Mathematic',
      grade: 'Grade 7',
      group_name: 'Morning Group',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Mon 17:00',
      price: 15,
    }).success).toBe(true)
  })
})

describe('classes with group names & multi-year Grade 7-12 documents', () => {
  it('supports group_name on classes, search, and document counts', async () => {
    const { client } = createGradeYearMockSupabase()

    const groupA = await createClass(client, {
      subject: 'Mathematic',
      grade: 'Grade 9',
      group_name: 'Group A',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Mon, Wed, Fri · 17:00–18:30',
      price: 15,
      currency: 'USD',
      active: true,
    })

    const groupB = await createClass(client, {
      subject: 'Mathematic',
      grade: 'Grade 9',
      group_name: 'Group B Evening',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Tue, Thu, Sat · 17:00–18:30',
      price: 15,
      currency: 'USD',
      active: true,
    })

    expect(groupA.group_name).toBe('Group A')
    expect(groupA.grade).toBe('Grade 9')

    await uploadDocument(client, {
      filename: 'g9-2026-ch1.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([1, 2, 3]),
      title: 'Grade 9 Chapter 1',
      description: null,
      category: 'notes',
      grade: 'Grade 9',
      academicYear: '2026-2027',
      classId: null,
      uploadedBy: crypto.randomUUID(),
    })

    const searchGroup = await listClasses(client, { q: 'Evening' })
    expect(searchGroup.map(c => c.id)).toEqual([groupB.id])
    expect(searchGroup[0]?.documentCount).toBe(1)

    const updated = await updateClass(client, groupA.id, { group_name: 'Group A Morning' })
    expect(updated.group_name).toBe('Group A Morning')
    expect(updated.documentCount).toBe(1)
  })

  it('shares Grade 9 documents across multiple groups & academic years while isolating Grade 12 and group-only files', async () => {
    const teacherId = crypto.randomUUID()
    const stuUser9A = crypto.randomUUID()
    const stuUser9B = crypto.randomUUID()
    const stuUser12 = crypto.randomUUID()
    const stu9AId = crypto.randomUUID()
    const stu9BId = crypto.randomUUID()
    const stu12Id = crypto.randomUUID()

    const { client } = createGradeYearMockSupabase()

    const g9GroupA = await createClass(client, {
      subject: 'Mathematic',
      grade: 'Grade 9',
      group_name: 'Group A',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Mon–Fri · 17:00–18:00',
      price: 15,
      currency: 'USD',
      active: true,
    })
    const g9GroupB = await createClass(client, {
      subject: 'Mathematic',
      grade: 'Grade 9',
      group_name: 'Group B',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Sat–Sun · 08:00–10:00',
      price: 15,
      currency: 'USD',
      active: true,
    })
    const g10Group = await createClass(client, {
      subject: 'Mathematic',
      grade: 'Grade 10',
      group_name: 'Evening',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Mon, Wed · 18:30–20:00',
      price: 18,
      currency: 'USD',
      active: true,
    })
    const g12Chem = await createClass(client, {
      subject: 'Chemistry',
      grade: 'Grade 12',
      group_name: 'BacII Prep',
      teacher_name: 'Teacher Dara',
      schedule_time: 'Tue, Thu · 18:00–19:30',
      price: 20,
      currency: 'USD',
      active: true,
    })

    await (client as any).from('students').insert([
      { id: stu9AId, full_name: 'Dara 9A', active: true, app_user_id: stuUser9A, class_id: g9GroupA.id },
      { id: stu9BId, full_name: 'Pisey 9B', active: true, app_user_id: stuUser9B, class_id: g9GroupB.id },
      { id: stu12Id, full_name: 'Kosal 12', active: true, app_user_id: stuUser12, class_id: g12Chem.id },
    ])

    // Upload Grade 9 docs across 3 academic years (shared across all Grade 9 groups)
    const g9Doc2024 = await uploadDocument(client, {
      filename: 'g9-2024-exam.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([1]),
      title: 'Grade 9 Diploma Exam 2024',
      description: 'Past paper archive',
      category: 'exam',
      grade: 'Grade 9',
      academicYear: '2024-2025',
      classId: null,
      uploadedBy: teacherId,
    })
    const g9Doc2025 = await uploadDocument(client, {
      filename: 'g9-2025-notes.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([2]),
      title: 'Grade 9 Geometry Notes 2025',
      description: null,
      category: 'notes',
      grade: 'Grade 9',
      academicYear: '2025-2026',
      classId: null,
      uploadedBy: teacherId,
    })
    const g9Doc2026 = await uploadDocument(client, {
      filename: 'g9-2026-syllabus.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([3]),
      title: 'Grade 9 Syllabus 2026',
      description: 'New academic year',
      category: 'syllabus',
      grade: 'Grade 9',
      academicYear: '2026-2027',
      classId: null,
      uploadedBy: teacherId,
    })

    // Group-specific file only for Group A
    const g9GroupAOnly = await uploadDocument(client, {
      filename: 'group-a-schedule.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([4]),
      title: 'Group A Extra Sheet',
      description: null,
      category: 'homework',
      grade: 'Grade 9',
      academicYear: '2026-2027',
      classId: g9GroupA.id,
      uploadedBy: teacherId,
    })

    // Grade 10 and Grade 12 docs + General doc
    const g10Doc = await uploadDocument(client, {
      filename: 'g10-trigonometry.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([5]),
      title: 'Grade 10 Trigonometry',
      description: null,
      category: 'notes',
      grade: 'Grade 10',
      academicYear: '2025-2026',
      classId: null,
      uploadedBy: teacherId,
    })
    const g12Doc = await uploadDocument(client, {
      filename: 'g12-organic.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([6]),
      title: 'Grade 12 Organic Chem',
      description: null,
      category: 'notes',
      grade: 'Grade 12',
      academicYear: '2026-2027',
      classId: null,
      uploadedBy: teacherId,
    })
    const generalDoc = await uploadDocument(client, {
      filename: 'center-rules.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([7]),
      title: 'Center Rules',
      description: null,
      category: 'general',
      grade: null,
      academicYear: '2026-2027',
      classId: null,
      uploadedBy: teacherId,
    })

    // Student 9A (Group A) sees all 3 years of Grade 9 + Group A specific + General
    const scope9A = await getStudentAccessScopeForUser(client, stuUser9A)
    expect(scope9A).toEqual({ classIds: [g9GroupA.id], grades: ['Grade 9'] })
    const docs9A = await listDocuments(client, {
      allowedClassIds: scope9A.classIds,
      allowedGrades: scope9A.grades,
    })
    expect(docs9A.map(d => d.id)).toEqual(
      expect.arrayContaining([g9Doc2026.id, g9Doc2025.id, g9Doc2024.id, g9GroupAOnly.id, generalDoc.id]),
    )
    expect(docs9A.map(d => d.id)).not.toContain(g10Doc.id)
    expect(docs9A.map(d => d.id)).not.toContain(g12Doc.id)
    // Sorted newest academic year first
    expect(docs9A[0]?.academic_year).toBe('2026-2027')
    expect(docs9A[docs9A.length - 1]?.academic_year).toBe('2024-2025')

    // Student 9B (Sisowath) sees all 3 years of Grade 9 + General, NOT Group A's private file
    const scope9B = await getStudentAccessScopeForUser(client, stuUser9B)
    const docs9B = await listDocuments(client, {
      allowedClassIds: scope9B.classIds,
      allowedGrades: scope9B.grades,
    })
    expect(docs9B.map(d => d.id)).toEqual(
      expect.arrayContaining([g9Doc2026.id, g9Doc2025.id, g9Doc2024.id, generalDoc.id]),
    )
    expect(docs9B.map(d => d.id)).not.toContain(g9GroupAOnly.id)

    await expect(createDocumentDownloadUrl(client, g9Doc2024.id, {
      allowedClassIds: scope9B.classIds,
      allowedGrades: scope9B.grades,
    })).resolves.toMatchObject({ title: 'Grade 9 Diploma Exam 2024' })

    await expect(createDocumentDownloadUrl(client, g9GroupAOnly.id, {
      allowedClassIds: scope9B.classIds,
      allowedGrades: scope9B.grades,
    })).rejects.toMatchObject({ statusCode: 403 })

    // Student 12 cannot access Grade 9 documents
    const scope12 = await getStudentAccessScopeForUser(client, stuUser12)
    await expect(createDocumentDownloadUrl(client, g9Doc2026.id, {
      allowedClassIds: scope12.classIds,
      allowedGrades: scope12.grades,
    })).rejects.toMatchObject({ statusCode: 403 })

    // Promote Student 9B to Grade 10 next year -> automatically switches library to Grade 10
    await updateStudent(client, stu9BId, { class_id: g10Group.id })
    const promotedScope = await getStudentAccessScopeForUser(client, stuUser9B)
    expect(promotedScope).toEqual({ classIds: [g10Group.id], grades: ['Grade 10'] })
    const promotedDocs = await listDocuments(client, {
      allowedClassIds: promotedScope.classIds,
      allowedGrades: promotedScope.grades,
    })
    expect(promotedDocs.map(d => d.id)).toEqual(expect.arrayContaining([g10Doc.id, generalDoc.id]))
    expect(promotedDocs.map(d => d.id)).not.toContain(g9Doc2026.id)

    // Teacher updates document grade and academic year
    const updatedDoc = await updateDocument(client, g9Doc2024.id, {
      grade: 'Grade 10',
      academic_year: '2024 / 2025',
    })
    expect(updatedDoc.grade).toBe('Grade 10')
    expect(updatedDoc.academic_year).toBe('2024-2025')
  })

  it('handles pre-0010 DB gracefully and warns clearly when writing new class group column', async () => {
    const { client } = createGradeYearMockSupabase({ missing0010Columns: true })

    await expect(createClass(client, {
      subject: 'Chemistry',
      grade: 'Grade 11',
      group_name: 'Group A',
      teacher_name: 'Teacher Sok',
      schedule_time: 'Mon 17:00',
      price: 15,
      currency: 'USD',
      active: true,
    })).rejects.toThrow(/0010_class_group_and_document_grade_year\.sql/)

    const legacyClass = await createClass(client, {
      subject: 'Chemistry',
      grade: 'Grade 11',
      teacher_name: 'Teacher Sok',
      schedule_time: 'Mon 17:00',
      price: 15,
      currency: 'USD',
      active: true,
    })
    expect(legacyClass.group_name).toBeNull()

    const doc = await uploadDocument(client, {
      filename: 'chem11.pdf',
      reportedMime: 'application/pdf',
      data: new Uint8Array([9, 9]),
      title: 'Chem 11 Notes',
      description: null,
      category: 'notes',
      grade: 'Grade 11',
      academicYear: '2026-2027',
      classId: legacyClass.id,
      uploadedBy: crypto.randomUUID(),
    })

    expect(doc.grade).toBe('Grade 11')
    expect(doc.academic_year).toBeNull()
  })
})
