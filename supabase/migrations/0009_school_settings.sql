-- ============================================================
-- 0009_school_settings.sql
-- Single-row school/center settings table (id = 'default').
-- RLS enabled with no public policies (deny-by-default).
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.school_settings (
  id                text primary key default 'default' check (id = 'default'),
  school_name       text not null default 'Class Manager',
  teacher_name      text,
  logo_storage_path text,
  logo_url          text,
  payment_qr_path   text,
  payment_qr_url    text,
  default_currency  text not null default 'USD' check (default_currency in ('USD', 'KHR')),
  exchange_rate_khr numeric(10, 2) not null default 4100 check (exchange_rate_khr > 0),
  default_language  text not null default 'en' check (default_language in ('en', 'km')),
  default_due_day   int not null default 5 check (default_due_day between 1 and 28),
  payment_methods   text[] not null default array['cash', 'bank_transfer', 'khqr'],
  academic_year     text not null default '2026-2027',
  last_backup_at    timestamptz,
  updated_at        timestamptz not null default now()
);

alter table public.school_settings enable row level security;

insert into public.school_settings (id)
values ('default')
on conflict (id) do nothing;
