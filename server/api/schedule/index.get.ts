/**
 * GET /api/schedule
 * Lists the weekly class schedule. Accessible to approved admins and students.
 */
export default defineEventHandler(async (event) => {
  await requireUser(event)
  const supabase = createSupabaseAdmin(event)

  const { data, error } = await supabase
    .from('class_schedule')
    .select('id, weekday, start_time, end_time, room')
    .order('weekday', { ascending: true })
    .order('start_time', { ascending: true })

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return data ?? []
})
