import { documentCategorySchema } from '#shared/schemas/documents'
import { readMultipartFormData } from 'h3'
import { uploadDocument } from '../../services/documents.service'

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

  const rawTitle = titlePart ? new TextDecoder().decode(titlePart.data).trim() : ''
  const rawDescription = descPart ? new TextDecoder().decode(descPart.data).trim() : ''
  const rawCategory = categoryPart ? new TextDecoder().decode(categoryPart.data).trim() : 'general'

  const parsedCategory = documentCategorySchema.safeParse(rawCategory || 'general')
  if (!parsedCategory.success) {
    throw createError({ statusCode: 400, message: 'Invalid document category' })
  }

  return uploadDocument(createSupabaseAdmin(event), {
    filename: filePart.filename,
    reportedMime: filePart.type || '',
    data: new Uint8Array(filePart.data),
    title: (rawTitle || filePart.filename).slice(0, 200),
    description: rawDescription ? rawDescription.slice(0, 1000) : null,
    category: parsedCategory.data,
    uploadedBy: user.userId,
  })
})
