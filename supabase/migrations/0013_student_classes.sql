-- ============================================================
-- 0013_student_classes.sql
-- Many-to-many join table so one student can study multiple
-- classes simultaneously while keeping students.class_id synced
-- to their primary class for backward compatibility.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.student_classes (
  student_id uuid not null references public.students(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  enrolled_at timestamptz not null default now(),
  primary key (student_id, class_id)
);

alter table public.student_classes enable row level security;

create index if not exists student_classes_class_idx
  on public.student_classes(class_id, student_id);

create index if not exists student_classes_student_idx
  on public.student_classes(student_id);

-- Backfill existing single-class enrollments into public.student_classes
insert into public.student_classes (student_id, class_id, enrolled_at)
select
  s.id,
  s.class_id,
  coalesce(s.enrollment_date::timestamptz, s.created_at, now())
from public.students s
where s.class_id is not null
on conflict (student_id, class_id) do nothing;
