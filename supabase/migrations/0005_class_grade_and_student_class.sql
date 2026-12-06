-- ============================================================
-- 0005_class_grade_and_student_class.sql
-- Adds grade category to classes (Grade 7..Grade 12) and ensures
-- students.class_id exists (safe even if 0004 was run earlier).
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.classes
  add column if not exists grade text;

create index if not exists classes_subject_grade_idx on public.classes(subject, grade);

alter table public.students
  add column if not exists class_id uuid references public.classes(id) on delete set null;

create index if not exists students_class_id_idx on public.students(class_id);

alter table public.announcements
  add column if not exists class_id uuid references public.classes(id) on delete set null;

create index if not exists announcements_class_id_idx on public.announcements(class_id);
