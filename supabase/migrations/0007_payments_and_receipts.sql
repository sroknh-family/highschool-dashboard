-- ============================================================
-- 0007_payments_and_receipts.sql
-- Upgrades public.payments with snapshotted base_amount, discounts,
-- adjustments, due_date, payment_method, reference_no, recorded_by,
-- expanded statuses ('overdue', 'waived'), and creates public.receipts.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.payments
  add column if not exists base_amount numeric(10, 2);

alter table public.payments
  add column if not exists discount_amount numeric(10, 2) not null default 0;

alter table public.payments
  drop constraint if exists payments_discount_amount_nonnegative;

alter table public.payments
  add constraint payments_discount_amount_nonnegative
  check (discount_amount >= 0);

alter table public.payments
  add column if not exists adjustment_amount numeric(10, 2) not null default 0;

alter table public.payments
  add column if not exists due_date date;

alter table public.payments
  add column if not exists payment_method text not null default 'cash';

alter table public.payments
  drop constraint if exists payments_payment_method_check;

alter table public.payments
  add constraint payments_payment_method_check
  check (payment_method in ('cash', 'bank_transfer', 'khqr'));

alter table public.payments
  add column if not exists reference_no text;

alter table public.payments
  add column if not exists recorded_by uuid references public.app_users(id) on delete set null;

alter table public.payments
  add column if not exists created_at timestamptz not null default now();

alter table public.payments
  add column if not exists updated_at timestamptz not null default now();

-- Snapshot base_amount on existing payments rows
update public.payments
set base_amount = amount
where base_amount is null;

-- Drop any existing status check constraint on public.payments, then add updated one
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.payments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.payments drop constraint %I', c_name);
  end loop;
end $$;

alter table public.payments
  add constraint payments_status_check
  check (status in ('paid', 'partial', 'unpaid', 'overdue', 'waived'));

create index if not exists payments_paid_at_idx on public.payments(paid_at desc);
create index if not exists payments_status_idx  on public.payments(status);

-- ── receipts ──────────────────────────────────────────────────────────────
create table if not exists public.receipts (
  id                    uuid primary key default gen_random_uuid(),
  receipt_number        text unique not null,
  payment_id            uuid not null references public.payments(id) on delete cascade,
  student_id            uuid not null references public.students(id) on delete cascade,
  student_name_snapshot text not null,
  student_code_snapshot text,
  class_name_snapshot   text,
  period                date not null,
  amount_paid           numeric(10, 2) not null,
  remaining_balance     numeric(10, 2) not null,
  currency              text not null default 'USD',
  payment_method        text not null default 'cash',
  payment_date          timestamptz not null default now(),
  school_name_snapshot  text not null,
  issued_by_name        text not null,
  note                  text,
  created_at            timestamptz not null default now()
);

alter table public.receipts enable row level security;

create index if not exists receipts_payment_id_idx   on public.receipts(payment_id);
create index if not exists receipts_student_id_idx   on public.receipts(student_id);
create index if not exists receipts_payment_date_idx on public.receipts(payment_date desc);
create index if not exists receipts_period_idx       on public.receipts(period desc);
