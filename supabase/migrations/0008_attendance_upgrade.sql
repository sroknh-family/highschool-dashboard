-- ============================================================
-- 0008_attendance_upgrade.sql
-- Upgrades public.class_sessions and public.attendance so multiple
-- classes can track sessions on the same date with notes and marked_by.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.class_sessions
  add column if not exists class_id uuid references public.classes(id) on delete set null;

-- Drop old single-column unique constraint on session_date if present
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.class_sessions'::regclass
      and contype = 'u'
      and pg_get_constraintdef(oid) ilike '%session_date%'
  loop
    execute format('alter table public.class_sessions drop constraint %I', c_name);
  end loop;
end $$;

create unique index if not exists class_sessions_date_class_uidx
  on public.class_sessions(session_date, class_id)
  where class_id is not null;

create unique index if not exists class_sessions_date_noclass_uidx
  on public.class_sessions(session_date)
  where class_id is null;

create index if not exists class_sessions_class_id_idx
  on public.class_sessions(class_id);

alter table public.attendance
  add column if not exists class_id uuid references public.classes(id) on delete set null;

alter table public.attendance
  add column if not exists attendance_date date;

alter table public.attendance
  add column if not exists note text;

alter table public.attendance
  add column if not exists marked_by uuid references public.app_users(id) on delete set null;

alter table public.attendance
  add column if not exists updated_at timestamptz not null default now();

-- Backfill attendance_date from class_sessions where missing
update public.attendance a
set attendance_date = s.session_date,
    class_id = coalesce(a.class_id, s.class_id)
from public.class_sessions s
where a.session_id = s.id
  and a.attendance_date is null;

create index if not exists attendance_date_idx     on public.attendance(attendance_date desc);
create index if not exists attendance_class_id_idx on public.attendance(class_id);

alter table public.class_sessions enable row level security;
alter table public.attendance enable row level security;
