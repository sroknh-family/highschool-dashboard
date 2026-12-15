-- ============================================================
-- 0014_payway_transactions.sql
-- Stores ABA PayWay checkout transactions (KHQR / ABA Mobile)
-- with idempotent settlement tracking linked to payments/receipts.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

create table if not exists public.payway_transactions (
  id                uuid primary key default gen_random_uuid(),
  tran_id           text unique not null,
  student_id        uuid not null references public.students(id) on delete cascade,
  app_user_id       uuid not null references public.app_users(id) on delete cascade,
  payment_id        uuid references public.payments(id) on delete set null,
  receipt_id        uuid references public.receipts(id) on delete set null,
  period            date not null,
  invoice_amount    numeric(10, 2) not null check (invoice_amount > 0),
  invoice_currency  text not null default 'USD',
  charged_amount    numeric(10, 2) not null check (charged_amount > 0),
  charged_currency  text not null default 'USD',
  payment_option    text not null default 'abapay_khqr_deeplink',
  status            text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled', 'expired', 'failed')),
  apv               text,
  bank_ref          text,
  payer_account     text,
  payment_type      text,
  qr_string         text,
  qr_image          text,
  abapay_deeplink   text,
  provider_status   jsonb,
  expires_at        timestamptz not null,
  paid_at           timestamptz,
  settled_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.payway_transactions enable row level security;

create index if not exists payway_transactions_student_period_idx
  on public.payway_transactions(student_id, period, status);

create index if not exists payway_transactions_user_created_idx
  on public.payway_transactions(app_user_id, created_at desc);
