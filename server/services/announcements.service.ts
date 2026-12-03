import type { CreateAnnouncementInput, UpdateAnnouncementInput } from '#shared/schemas/announcements'
import type { AnnouncementCategory, AnnouncementDTO } from '#shared/types/domain'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createError } from 'h3'

function isMissingColumnError(err: { code?: string, message?: string } | null): boolean {
  if (!err)
    return false
  return err.code === '42703'
    || err.code === 'PGRST204'
    || /does not exist|schema cache/i.test(err.message || '')
}

function normalizeAnnouncement(row: {
  id: string
  title: string
  body: string
  category?: string | null
  pinned: boolean
  published: boolean
  created_at: string
  updated_at?: string | null
}): AnnouncementDTO {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    category: (row.category || 'general') as AnnouncementCategory,
    pinned: row.pinned,
    published: row.published,
    created_at: row.created_at,
    updated_at: row.updated_at || row.created_at,
  }
}

export async function listAnnouncements(
  supabase: SupabaseClient,
  opts: { includeDrafts: boolean, q?: string, category?: string },
): Promise<AnnouncementDTO[]> {
  let query = supabase
    .from('announcements')
    .select('id, title, body, category, pinned, published, created_at, updated_at')
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: false })

  if (!opts.includeDrafts)
    query = query.eq('published', true)

  const primaryRes = await query
  let rawRows: Array<{
    id: string
    title: string
    body: string
    category?: string | null
    pinned: boolean
    published: boolean
    created_at: string
    updated_at?: string | null
  }>

  if (isMissingColumnError(primaryRes.error)) {
    let fallbackQuery = supabase
      .from('announcements')
      .select('id, title, body, pinned, published, created_at')
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false })

    if (!opts.includeDrafts)
      fallbackQuery = fallbackQuery.eq('published', true)

    const fallbackRes = await fallbackQuery
    if (fallbackRes.error) {
      throw createError({ statusCode: 500, message: fallbackRes.error.message })
    }
    rawRows = fallbackRes.data ?? []
  }
  else {
    if (primaryRes.error) {
      throw createError({ statusCode: 500, message: primaryRes.error.message })
    }
    rawRows = primaryRes.data ?? []
  }

  let items = rawRows.map(normalizeAnnouncement)

  const category = String(opts.category || '').trim()
  if (category && category !== 'all') {
    items = items.filter(a => a.category === category)
  }

  const q = String(opts.q || '').trim().toLowerCase()
  if (q) {
    items = items.filter(a =>
      a.title.toLowerCase().includes(q)
      || a.body.toLowerCase().includes(q),
    )
  }

  return items
}

export async function createAnnouncement(
  supabase: SupabaseClient,
  userId: string,
  input: CreateAnnouncementInput,
): Promise<AnnouncementDTO> {
  const primaryRes = await supabase
    .from('announcements')
    .insert({
      title: input.title,
      body: input.body,
      category: input.category,
      pinned: input.pinned,
      published: input.published,
      created_by: userId,
    })
    .select('id, title, body, category, pinned, published, created_at, updated_at')
    .single()

  if (isMissingColumnError(primaryRes.error)) {
    const fallbackRes = await supabase
      .from('announcements')
      .insert({
        title: input.title,
        body: input.body,
        pinned: input.pinned,
        published: input.published,
        created_by: userId,
      })
      .select('id, title, body, pinned, published, created_at')
      .single()

    if (fallbackRes.error || !fallbackRes.data) {
      throw createError({ statusCode: 500, message: fallbackRes.error?.message || 'Failed to create announcement' })
    }
    return normalizeAnnouncement(fallbackRes.data)
  }

  if (primaryRes.error || !primaryRes.data) {
    throw createError({ statusCode: 500, message: primaryRes.error?.message || 'Failed to create announcement' })
  }

  return normalizeAnnouncement(primaryRes.data)
}

export async function updateAnnouncement(
  supabase: SupabaseClient,
  id: string,
  input: UpdateAnnouncementInput,
): Promise<AnnouncementDTO> {
  const updateFields: Record<string, unknown> = {}
  if (input.title !== undefined)
    updateFields.title = input.title
  if (input.body !== undefined)
    updateFields.body = input.body
  if (input.category !== undefined)
    updateFields.category = input.category
  if (input.pinned !== undefined)
    updateFields.pinned = input.pinned
  if (input.published !== undefined)
    updateFields.published = input.published

  if (Object.keys(updateFields).length === 0) {
    throw createError({ statusCode: 400, message: 'No fields to update' })
  }

  const primaryRes = await supabase
    .from('announcements')
    .update({ ...updateFields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id, title, body, category, pinned, published, created_at, updated_at')
    .maybeSingle()

  if (isMissingColumnError(primaryRes.error)) {
    const fallbackFields: Record<string, unknown> = {}
    if (input.title !== undefined)
      fallbackFields.title = input.title
    if (input.body !== undefined)
      fallbackFields.body = input.body
    if (input.pinned !== undefined)
      fallbackFields.pinned = input.pinned
    if (input.published !== undefined)
      fallbackFields.published = input.published

    if (Object.keys(fallbackFields).length === 0) {
      const existing = await supabase
        .from('announcements')
        .select('id, title, body, pinned, published, created_at')
        .eq('id', id)
        .maybeSingle()
      if (existing.error)
        throw createError({ statusCode: 500, message: existing.error.message })
      if (!existing.data)
        throw createError({ statusCode: 404, message: 'Announcement not found' })
      return normalizeAnnouncement(existing.data)
    }

    const fallbackRes = await supabase
      .from('announcements')
      .update(fallbackFields)
      .eq('id', id)
      .select('id, title, body, pinned, published, created_at')
      .maybeSingle()

    if (fallbackRes.error)
      throw createError({ statusCode: 500, message: fallbackRes.error.message })
    if (!fallbackRes.data)
      throw createError({ statusCode: 404, message: 'Announcement not found' })

    return normalizeAnnouncement(fallbackRes.data)
  }

  if (primaryRes.error)
    throw createError({ statusCode: 500, message: primaryRes.error.message })
  if (!primaryRes.data)
    throw createError({ statusCode: 404, message: 'Announcement not found' })

  return normalizeAnnouncement(primaryRes.data)
}

export async function deleteAnnouncement(supabase: SupabaseClient, id: string) {
  const { error } = await supabase
    .from('announcements')
    .delete()
    .eq('id', id)

  if (error) {
    throw createError({ statusCode: 500, message: error.message })
  }

  return { ok: true }
}
