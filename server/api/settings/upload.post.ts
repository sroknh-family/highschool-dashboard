import { readMultipartFormData } from 'h3'
import { uploadSchoolAsset } from '../../services/settings.service'

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })

  const parts = await readMultipartFormData(event)
  if (!parts || parts.length === 0) {
    throw createError({ statusCode: 400, message: 'Missing multipart form data' })
  }

  const kindPart = parts.find(p => p.name === 'kind')
  const kind = kindPart ? new TextDecoder().decode(kindPart.data).trim() : ''
  if (kind !== 'logo' && kind !== 'khqr') {
    throw createError({ statusCode: 400, message: 'Invalid upload kind (expected logo or khqr)' })
  }

  const filePart = parts.find(p => p.name === 'file' && p.data)
  if (!filePart || !filePart.filename) {
    throw createError({ statusCode: 400, message: 'Image file is required' })
  }

  const res = await uploadSchoolAsset(createSupabaseAdmin(event), kind, {
    filename: filePart.filename,
    reportedMime: filePart.type || '',
    data: new Uint8Array(filePart.data),
  })
  publishRealtimeTopics(event, ['settings'])
  return res
})
