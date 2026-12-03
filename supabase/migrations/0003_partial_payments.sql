-- ============================================================
-- 0003_partial_payments.sql
-- Adds partial payment support (`paid_amount` and `'partial'` status)
-- to `public.payments`.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.payments
  add column if not exists paid_amount numeric(10, 2) not null default 0;

-- Backfill existing paid rows so paid_amount matches their full amount
update public.payments
set paid_amount = amount
where status = 'paid' and paid_amount = 0;

-- Drop any existing status check constraint on public.payments, then add updated one
do $$
declare
  c_name text;
begin
  select conname into c_name
  from pg_constraint
  where conrelid = 'public.payments'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%status%';

  if c_name is not null then
    execute format('alter table public.payments drop constraint %I', c_name);
  end if;
end $$;

alter table public.payments
  add constraint payments_status_check
  check (status in ('paid', 'partial', 'unpaid'));

alter table public.payments
  drop constraint if exists payments_paid_amount_nonnegative;

alter table public.payments
  add constraint payments_paid_amount_nonnegative
  check (paid_amount >= 0);
