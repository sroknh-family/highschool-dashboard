import { documentCategorySchema } from '#shared/schemas/documents'
import { readMultipartFormData } from 'h3'
import { z } from 'zod'
import { uploadDocument } from '../../services/documents.service'

const classIdSchema = z.string().uuid()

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

  const rawTitle = titlePart ? new TextDecoder().decode(titlePart.data).trim() : ''
  const rawDescription = descPart ? new TextDecoder().decode(descPart.data).trim() : ''
  const rawCategory = categoryPart ? new TextDecoder().decode(categoryPart.data).trim() : 'general'
  const rawClassId = classIdPart ? new TextDecoder().decode(classIdPart.data).trim() : ''

  const parsedCategory = documentCategorySchema.safeParse(rawCategory || 'general')
  if (!parsedCategory.success) {
    throw createError({ statusCode: 400, message: 'Invalid document category' })
  }

  let classId: string | null = null
  if (rawClassId && rawClassId !== '__none__') {
    const parsedClass = classIdSchema.safeParse(rawClassId)
    if (!parsedClass.success) {
      throw createError({ statusCode: 400, message: 'Invalid class_id' })
    }
    classId = parsedClass.data
  }

  const res = await uploadDocument(createSupabaseAdmin(event), {
    filename: filePart.filename,
    reportedMime: filePart.type || '',
    data: new Uint8Array(filePart.data),
    title: (rawTitle || filePart.filename).slice(0, 200),
    description: rawDescription ? rawDescription.slice(0, 1000) : null,
    category: parsedCategory.data,
    classId,
    uploadedBy: user.userId,
  })
  publishRealtimeTopics(event, ['documents', 'classes'])
  return res
})
