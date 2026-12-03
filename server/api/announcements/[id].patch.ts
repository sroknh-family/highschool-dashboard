/**
 * PATCH /api/announcements/:id
 * Updates an announcement (title, body, pinned, published). Admin only.
 */
import { z } from 'zod'

const updateAnnouncementSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().min(1).max(5000).optional(),
  pinned: z.boolean().optional(),
  published: z.boolean().optional(),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  await requireUser(event, { roles: ['admin'] })
  const id = parseUuidParam(event, 'id')
  const body = await parseBody(event, updateAnnouncementSchema)

  const updateFields: Record<string, unknown> = {}
  if (body.title !== undefined)
    updateFields.title = body.title
  if (body.body !== undefined)
    updateFields.body = body.body
  if (body.pinned !== undefined)
    updateFields.pinned = body.pinned
  if (body.published !== undefined)
    updateFields.published = body.published

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const supabase = createSupabaseAdmin(event)
  const { data, error } = await supabase
    .from('announcements')
    .update(updateFields)
    .eq('id', id)
    .select('id, title, body, pinned, published, created_at')
    .maybeSingle()

  if (error)
    throw createError({ statusCode: 500, message: error.message })
  if (!data)
    throw createError({ statusCode: 404, message: 'Announcement not found' })

  return data
})
