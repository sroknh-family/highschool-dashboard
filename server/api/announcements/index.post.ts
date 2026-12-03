/**
 * POST /api/announcements
 * Creates a new announcement. Admin only.
 */
import { z } from 'zod'

const createAnnouncementSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  body: z.string().trim().min(1, 'Body is required').max(5000),
  pinned: z.boolean().optional().default(false),
  published: z.boolean().optional().default(true),
})

export default defineEventHandler(async (event) => {
  checkOrigin(event)
  const user = await requireUser(event, { roles: ['admin'] })
  const body = await parseBody(event, createAnnouncementSchema)

  const supabase = createSupabaseAdmin(event)
  const { data, error } = await supabase
    .from('announcements')
    .insert({
      title: body.title,
      body: body.body,
      pinned: body.pinned,
      published: body.published,
      created_by: user.userId,
    })
    .select('id, title, body, pinned, published, created_at')
    .single()

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data
})
