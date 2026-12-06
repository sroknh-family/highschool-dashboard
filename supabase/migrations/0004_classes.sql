-- ============================================================
-- 0004_classes.sql
-- Adds classes (subject, teacher, schedule time, price) and links
-- documents to an optional class_id for student class categorization.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.classes (
  id            uuid primary key default gen_random_uuid(),
  subject       text not null,
  grade         text,
  teacher_name  text not null,
  schedule_time text not null,
  price         numeric(10, 2) not null default 0 check (price >= 0),
  currency      text not null default 'USD',
  description   text,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.classes enable row level security;

create index if not exists classes_active_idx on public.classes(active);
create index if not exists classes_created_at_idx on public.classes(created_at desc);

alter table public.documents
  add column if not exists class_id uuid references public.classes(id) on delete set null;

create index if not exists documents_class_id_idx on public.documents(class_id);

alter table public.students
  add column if not exists class_id uuid references public.classes(id) on delete set null;

create index if not exists students_class_id_idx on public.students(class_id);
