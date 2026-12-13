-- ============================================================
-- 0006_students_upgrade.sql
-- Upgrades public.students with student_code, gender, parent_phone,
-- address, enrollment_date, study_time, custom fee override,
-- discount_amount, is_free_tuition, and notes.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.students
  add column if not exists student_code text;

alter table public.students
  add column if not exists gender text;

alter table public.students
  drop constraint if exists students_gender_check;

alter table public.students
  add constraint students_gender_check
  check (gender is null or gender in ('male', 'female', 'other'));

alter table public.students
  add column if not exists parent_phone text;

alter table public.students
  add column if not exists address text;

alter table public.students
  add column if not exists enrollment_date date not null default current_date;

alter table public.students
  add column if not exists study_time text;

alter table public.students
  add column if not exists custom_fee_override numeric(10, 2);

alter table public.students
  drop constraint if exists students_custom_fee_override_nonnegative;

alter table public.students
  add constraint students_custom_fee_override_nonnegative
  check (custom_fee_override is null or custom_fee_override >= 0);

alter table public.students
  add column if not exists discount_amount numeric(10, 2) not null default 0;

alter table public.students
  drop constraint if exists students_discount_amount_nonnegative;

alter table public.students
  add constraint students_discount_amount_nonnegative
  check (discount_amount >= 0);

alter table public.students
  add column if not exists is_free_tuition boolean not null default false;

alter table public.students
  add column if not exists notes text;

-- Idempotent backfill of student_code (STU-YYYY-NNNN) for existing rows
do $$
declare
  rec record;
  yr int;
  next_seq int;
  year_max int;
begin
  for rec in
    select id, coalesce(enrollment_date, created_at::date, current_date) as ref_date
    from public.students
    where student_code is null
    order by created_at asc, id asc
  loop
    yr := extract(year from rec.ref_date)::int;

    select coalesce(max((regexp_match(student_code, '^STU-' || yr::text || '-([0-9]+)$'))[1]::int), 0)
    into year_max
    from public.students
    where student_code ~ ('^STU-' || yr::text || '-[0-9]+$');

    next_seq := year_max + 1;

    update public.students
    set student_code = 'STU-' || yr::text || '-' || lpad(next_seq::text, 4, '0')
    where id = rec.id and student_code is null;
  end loop;
end $$;

create unique index if not exists students_student_code_uidx
  on public.students(student_code)
  where student_code is not null;

create index if not exists students_enrollment_date_idx
  on public.students(enrollment_date desc);

alter table public.students enable row level security;
