-- ============================================================
-- 0016_class_overrides_and_announcement_schedule.sql
-- Adds single-day class cancellations & make-up rescheduling
-- (class_session_overrides) plus optional date/time fields
-- on announcements so scheduled notices appear on the timetable.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.class_session_overrides (
  id                uuid primary key default gen_random_uuid(),
  class_id          uuid not null references public.classes(id) on delete cascade,
  original_date     date not null,
  status            text not null check (status in ('cancelled', 'rescheduled')),
  reason            text,
  makeup_date       date,
  makeup_start_time time,
  makeup_end_time   time,
  created_by        uuid references public.app_users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  unique (class_id, original_date),

  constraint class_session_overrides_makeup_check
    check (
      (
        status = 'cancelled'
        and makeup_date is null
        and makeup_start_time is null
        and makeup_end_time is null
      )
      or
      (
        status = 'rescheduled'
        and makeup_date is not null
        and makeup_start_time is not null
        and makeup_end_time is not null
        and makeup_end_time > makeup_start_time
      )
    )
);

create index if not exists class_session_overrides_class_date_idx
  on public.class_session_overrides(class_id, original_date);

create index if not exists class_session_overrides_makeup_date_idx
  on public.class_session_overrides(makeup_date)
  where makeup_date is not null;

alter table public.class_session_overrides enable row level security;

alter table public.announcements
  add column if not exists event_date date,
  add column if not exists start_time time,
  add column if not exists end_time time;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'announcements_schedule_check'
  ) then
    alter table public.announcements
      add constraint announcements_schedule_check
      check (
        (event_date is null and start_time is null and end_time is null)
        or
        (
          event_date is not null
          and start_time is not null
          and end_time is not null
          and end_time > start_time
        )
      );
  end if;
end $$;

create index if not exists announcements_event_date_idx
  on public.announcements(event_date)
  where event_date is not null;

alter table public.announcements
  add column if not exists target_class_ids uuid[] null;

create index if not exists announcements_target_class_ids_idx
  on public.announcements using gin (target_class_ids)
  where target_class_ids is not null;
