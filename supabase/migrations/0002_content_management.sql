-- ============================================================
-- 0002_content_management.sql
-- Adds categories to documents & announcements plus updated_at
-- on announcements so content can be organized and filtered.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.documents
  add column if not exists category text not null default 'general'
    check (category in ('general', 'notes', 'homework', 'exam', 'syllabus'));

create index if not exists documents_category_idx on public.documents(category);

alter table public.announcements
  add column if not exists category text not null default 'general'
    check (category in ('general', 'homework', 'exam', 'schedule', 'reminder'));

alter table public.announcements
  add column if not exists updated_at timestamptz not null default now();

create index if not exists announcements_category_idx on public.announcements(category);
