-- ============================================================
-- 0015_timetable_events.sql
-- Private teacher custom timetable blocks (one-off or weekly
-- repeating) for /admin/timetable.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.timetable_events (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.app_users(id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  note        text,
  color       text not null default 'blue',
  start_time  time not null,
  end_time    time not null,
  event_date  date,
  repeat_days smallint[],
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint timetable_events_time_order_check
    check (end_time > start_time),

  constraint timetable_events_schedule_xor_check
    check (
      (event_date is not null and repeat_days is null)
      or
      (
        event_date is null
        and repeat_days is not null
        and cardinality(repeat_days) between 1 and 7
        and repeat_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
      )
    )
);

create index if not exists timetable_events_teacher_id_idx
  on public.timetable_events(teacher_id);

alter table public.timetable_events enable row level security;

-- Helper check: only the owning approved admin can access their private blocks.
-- Note: Nuxt API routes also enforce teacher_id = session.userId server-side.
drop policy if exists timetable_events_admin_select on public.timetable_events;
create policy timetable_events_admin_select
  on public.timetable_events
  for select
  to authenticated
  using (
    teacher_id = auth.uid()
    and exists (
      select 1
      from public.app_users u
      where u.id = auth.uid()
        and u.role = 'admin'
        and u.status = 'approved'
    )
  );

drop policy if exists timetable_events_admin_insert on public.timetable_events;
create policy timetable_events_admin_insert
  on public.timetable_events
  for insert
  to authenticated
  with check (
    teacher_id = auth.uid()
    and exists (
      select 1
      from public.app_users u
      where u.id = auth.uid()
        and u.role = 'admin'
        and u.status = 'approved'
    )
  );

drop policy if exists timetable_events_admin_update on public.timetable_events;
create policy timetable_events_admin_update
  on public.timetable_events
  for update
  to authenticated
  using (
    teacher_id = auth.uid()
    and exists (
      select 1
      from public.app_users u
      where u.id = auth.uid()
        and u.role = 'admin'
        and u.status = 'approved'
    )
  )
  with check (
    teacher_id = auth.uid()
    and exists (
      select 1
      from public.app_users u
      where u.id = auth.uid()
        and u.role = 'admin'
        and u.status = 'approved'
    )
  );

drop policy if exists timetable_events_admin_delete on public.timetable_events;
create policy timetable_events_admin_delete
  on public.timetable_events
  for delete
  to authenticated
  using (
    teacher_id = auth.uid()
    and exists (
      select 1
      from public.app_users u
      where u.id = auth.uid()
        and u.role = 'admin'
        and u.status = 'approved'
    )
  );
