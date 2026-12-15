-- ============================================================
-- 0010_class_group_and_document_grade_year.sql
-- Adds group_name to classes, enforces Grade 7..12 category on
-- classes.grade, and organizes documents by grade and
-- academic_year (e.g. 2026-2027).
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.classes
  add column if not exists group_name text;

create index if not exists classes_grade_idx
  on public.classes(grade);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'classes_grade_check'
  ) then
    alter table public.classes
      add constraint classes_grade_check
      check (grade is null or grade in ('Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12'));
  end if;
end $$;

alter table public.documents
  add column if not exists grade text,
  add column if not exists academic_year text;

create index if not exists documents_grade_year_idx
  on public.documents(grade, academic_year desc);

create index if not exists documents_academic_year_idx
  on public.documents(academic_year desc);

-- Backfill grade from linked class where missing
update public.documents d
set grade = c.grade
from public.classes c
where d.class_id = c.id
  and d.grade is null
  and c.grade is not null;

-- Backfill academic_year from school_settings or document upload year
update public.documents
set academic_year = coalesce(
  (select academic_year from public.school_settings where id = 'default'),
  to_char(created_at, 'YYYY') || '-' || to_char(created_at + interval '1 year', 'YYYY')
)
where academic_year is null;
