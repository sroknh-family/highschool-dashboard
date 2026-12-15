-- ============================================================
-- 0012_class_enrollment_requests.sql
-- 1) Adds public.class_enrollment_requests so approved students
--    can apply to study a class and wait for teacher approval.
-- 2) Backfills public.students rows for already-approved
--    student Telegram accounts (role = 'student', status = 'approved')
--    that were previously unlinked.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.class_enrollment_requests (
  id uuid primary key default gen_random_uuid(),
  app_user_id uuid not null references public.app_users(id) on delete cascade,
  student_id uuid references public.students(id) on delete set null,
  class_id uuid not null references public.classes(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  note text,
  reviewed_by uuid references public.app_users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.class_enrollment_requests enable row level security;

create index if not exists class_enrollment_requests_status_created_idx
  on public.class_enrollment_requests(status, created_at desc);

create index if not exists class_enrollment_requests_user_idx
  on public.class_enrollment_requests(app_user_id, created_at desc);

create index if not exists class_enrollment_requests_class_idx
  on public.class_enrollment_requests(class_id, status);

create unique index if not exists class_enrollment_requests_unique_pending_idx
  on public.class_enrollment_requests(app_user_id, class_id)
  where status = 'pending';

-- Backfill unlinked approved student users into public.students
do $$
declare
  u record;
  yr int;
  year_max int;
  next_seq int;
  display_name text;
  contact_text text;
begin
  for u in
    select
      au.id,
      au.name,
      au.username,
      au.telegram_id,
      coalesce(au.approved_at, au.created_at, now()) as ref_date
    from public.app_users au
    where au.role = 'student'
      and au.status = 'approved'
      and not exists (
        select 1
        from public.students s
        where s.app_user_id = au.id
      )
    order by au.created_at asc, au.id asc
  loop
    yr := extract(year from (u.ref_date at time zone 'UTC'))::int;

    select coalesce(max((regexp_match(student_code, '^STU-' || yr::text || '-([0-9]+)$'))[1]::int), 0)
    into year_max
    from public.students
    where student_code ~ ('^STU-' || yr::text || '-[0-9]+$');

    next_seq := year_max + 1;

    display_name := coalesce(
      nullif(btrim(u.name), ''),
      case when nullif(btrim(u.username), '') is not null then '@' || btrim(u.username) else null end,
      'Student ' || u.telegram_id::text
    );

    contact_text := case
      when nullif(btrim(u.username), '') is not null then '@' || btrim(u.username)
      else null
    end;

    insert into public.students (
      full_name,
      contact,
      active,
      app_user_id,
      class_id,
      student_code
    )
    values (
      display_name,
      contact_text,
      true,
      u.id,
      null,
      'STU-' || yr::text || '-' || lpad(next_seq::text, 4, '0')
    );
  end loop;
end $$;
