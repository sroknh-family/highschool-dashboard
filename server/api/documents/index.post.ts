import {
  academicYearSchema,
  documentCategorySchema,
  documentGradeSchema,
} from '#shared/schemas/documents'
import { readMultipartFormData } from 'h3'
import { z } from 'zod'
import { uploadDocument } from '../../services/documents.service'
import { getSchoolSettings } from '../../services/settings.service'

const uuidSchema = z.string().uuid()

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })

  const parts = await readMultipartFormData(event)
  if (!parts || parts.length === 0) {
    throw createError({ statusCode: 400, message: 'Missing multipart form data' })
  }

  const filePart = parts.find(p => p.name === 'file' && p.data)
  if (!filePart || !filePart.filename) {
    throw createError({ statusCode: 400, message: 'File is required' })
  }

  const titlePart = parts.find(p => p.name === 'title')
  const descPart = parts.find(p => p.name === 'description')
  const categoryPart = parts.find(p => p.name === 'category')
  const classIdPart = parts.find(p => p.name === 'class_id')
  const gradePart = parts.find(p => p.name === 'grade')
  const academicYearPart = parts.find(p => p.name === 'academic_year')
  const folderIdPart = parts.find(p => p.name === 'folder_id')
  const isPublicPart = parts.find(p => p.name === 'is_public')

  const rawTitle = titlePart ? new TextDecoder().decode(titlePart.data).trim() : ''
  const rawDescription = descPart ? new TextDecoder().decode(descPart.data).trim() : ''
  const rawCategory = categoryPart ? new TextDecoder().decode(categoryPart.data).trim() : 'general'
  const rawClassId = classIdPart ? new TextDecoder().decode(classIdPart.data).trim() : ''
  const rawGrade = gradePart ? new TextDecoder().decode(gradePart.data).trim() : ''
  const rawAcademicYear = academicYearPart ? new TextDecoder().decode(academicYearPart.data).trim() : ''
  const rawFolderId = folderIdPart ? new TextDecoder().decode(folderIdPart.data).trim() : ''
  const rawIsPublic = isPublicPart ? new TextDecoder().decode(isPublicPart.data).trim().toLowerCase() : ''

  const parsedCategory = documentCategorySchema.safeParse(rawCategory || 'general')
  if (!parsedCategory.success) {
    throw createError({ statusCode: 400, message: 'Invalid document category' })
  }

  let classId: string | null = null
  if (rawClassId && rawClassId !== '__none__') {
    const parsedClass = uuidSchema.safeParse(rawClassId)
    if (!parsedClass.success) {
      throw createError({ statusCode: 400, message: 'Invalid class_id' })
    }
    classId = parsedClass.data
  }

  let folderId: string | null = null
  if (rawFolderId && rawFolderId !== '__none__') {
    const parsedFolder = uuidSchema.safeParse(rawFolderId)
    if (!parsedFolder.success) {
      throw createError({ statusCode: 400, message: 'Invalid folder_id' })
    }
    folderId = parsedFolder.data
  }

  let grade: string | null = null
  if (rawGrade && rawGrade !== '__none__') {
    const parsedGrade = documentGradeSchema.safeParse(rawGrade)
    if (!parsedGrade.success) {
      throw createError({ statusCode: 400, message: 'Invalid grade' })
    }
    grade = parsedGrade.data
  }

  const supabase = createSupabaseAdmin(event)

  let academicYear: string
  if (rawAcademicYear) {
    const parsedYear = academicYearSchema.safeParse(rawAcademicYear)
    if (!parsedYear.success) {
      throw createError({ statusCode: 400, message: 'Invalid academic_year' })
    }
    academicYear = parsedYear.data
  }
  else {
    const settings = await getSchoolSettings(supabase)
    academicYear = settings.academic_year
  }

  const isPublic = rawIsPublic === 'true' || rawIsPublic === '1'

  const res = await uploadDocument(supabase, {
    filename: filePart.filename,
    reportedMime: filePart.type || '',
    data: new Uint8Array(filePart.data),
    title: (rawTitle || filePart.filename).slice(0, 200),
    description: rawDescription ? rawDescription.slice(0, 1000) : null,
    category: parsedCategory.data,
    classId,
    grade,
    academicYear,
    folderId,
    isPublic,
    uploadedBy: user.userId,
  })
  publishRealtimeTopics(event, ['documents', 'classes'])
  return res
})
