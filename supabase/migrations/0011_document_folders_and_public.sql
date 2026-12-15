-- ============================================================
-- 0011_document_folders_and_public.sql
-- Adds nested document_folders (folder inside folder) and
-- is_public visibility on both folders and documents so teachers
-- can share study materials publicly at /library or privately
-- by Grade (7..12) / Class Group.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.document_folders (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  parent_id     uuid references public.document_folders(id) on delete cascade,
  grade         text check (grade is null or grade in ('Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12')),
  academic_year text,
  class_id      uuid references public.classes(id) on delete set null,
  is_public     boolean not null default false,
  created_by    uuid references public.app_users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.document_folders enable row level security;

create index if not exists document_folders_parent_id_idx
  on public.document_folders(parent_id);

create index if not exists document_folders_grade_year_idx
  on public.document_folders(grade, academic_year desc);

create index if not exists document_folders_public_idx
  on public.document_folders(is_public)
  where is_public = true;

alter table public.documents
  add column if not exists folder_id uuid references public.document_folders(id) on delete set null,
  add column if not exists is_public boolean not null default false;

create index if not exists documents_folder_id_idx
  on public.documents(folder_id);

create index if not exists documents_is_public_idx
  on public.documents(is_public)
  where is_public = true;
