-- ABA PayWay Card payments, payment_events audit log, and multi-teacher RLS isolation

-- 1) Multi-teacher ownership columns (nullable for backward compatibility with single-teacher setups)
alter table public.classes
  add column if not exists teacher_id uuid references public.app_users(id) on delete set null;

alter table public.students
  add column if not exists teacher_id uuid references public.app_users(id) on delete set null;

alter table public.payments
  add column if not exists teacher_id uuid references public.app_users(id) on delete set null,
  add column if not exists class_id uuid references public.classes(id) on delete set null,
  add column if not exists payer_masked text;

-- 2) Expand payments.payment_method constraint to support 'card'
alter table public.payments
  drop constraint if exists payments_payment_method_check;

alter table public.payments
  add constraint payments_payment_method_check
  check (payment_method in ('cash', 'bank_transfer', 'khqr', 'card'));

-- 3) Upgrade payway_transactions for per-teacher attribution, card checkout, and audit metadata
alter table public.payway_transactions
  add column if not exists teacher_id uuid references public.app_users(id) on delete set null,
  add column if not exists class_id uuid references public.classes(id) on delete set null,
  add column if not exists billing_month text,
  add column if not exists expected_amount numeric(10, 2),
  add column if not exists method text not null default 'khqr',
  add column if not exists provider text not null default 'payway',
  add column if not exists payer_masked text,
  add column if not exists created_by uuid references public.app_users(id) on delete set null;

alter table public.payway_transactions
  drop constraint if exists payway_transactions_method_check;

alter table public.payway_transactions
  add constraint payway_transactions_method_check
  check (method in ('card', 'khqr'));

update public.payway_transactions
set
  billing_month = coalesce(billing_month, to_char(period, 'YYYY-MM')),
  method = case when payment_option = 'cards' then 'card' else 'khqr' end
where billing_month is null or method is null;

-- 4) Audit log table for every payment lifecycle transition
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payway_transactions(id) on delete cascade,
  teacher_id uuid references public.app_users(id) on delete set null,
  student_id uuid not null references public.students(id) on delete cascade,
  event text not null check (
    event in (
      'created',
      'callback_received',
      'verified',
      'marked_paid',
      'rejected_mismatch',
      'failed',
      'cancelled',
      'expired'
    )
  ),
  detail jsonb,
  created_at timestamptz not null default now()
);

create index if not exists classes_teacher_id_idx on public.classes(teacher_id);
create index if not exists students_teacher_id_idx on public.students(teacher_id);
create index if not exists payments_teacher_id_idx on public.payments(teacher_id);
create index if not exists payway_transactions_teacher_id_idx on public.payway_transactions(teacher_id);
create index if not exists payway_transactions_billing_month_idx on public.payway_transactions(billing_month);
create index if not exists payment_events_payment_id_idx on public.payment_events(payment_id, created_at desc);

-- 5) Strict Row Level Security:
--    - Service role bypasses RLS for authoritative server writes.
--    - Teachers see ONLY rows owned by auth.uid().
--    - Students see ONLY their own linked student records and payments.
--    - Clients can NEVER insert, update, or delete payment rows or events.
alter table public.payment_events enable row level security;

drop policy if exists "students_select_teacher_or_self" on public.students;
create policy "students_select_teacher_or_self"
on public.students
for select
to authenticated
using (
  teacher_id = auth.uid()
  or app_user_id = auth.uid()
);

drop policy if exists "payments_select_teacher_or_self" on public.payments;
create policy "payments_select_teacher_or_self"
on public.payments
for select
to authenticated
using (
  teacher_id = auth.uid()
  or exists (
    select 1
    from public.students s
    where s.id = payments.student_id
      and (s.teacher_id = auth.uid() or s.app_user_id = auth.uid())
  )
);

drop policy if exists "payway_transactions_select_teacher_or_self" on public.payway_transactions;
create policy "payway_transactions_select_teacher_or_self"
on public.payway_transactions
for select
to authenticated
using (
  teacher_id = auth.uid()
  or exists (
    select 1
    from public.students s
    where s.id = payway_transactions.student_id
      and (s.teacher_id = auth.uid() or s.app_user_id = auth.uid())
  )
);

drop policy if exists "payment_events_select_teacher_or_self" on public.payment_events;
create policy "payment_events_select_teacher_or_self"
on public.payment_events
for select
to authenticated
using (
  teacher_id = auth.uid()
  or exists (
    select 1
    from public.students s
    where s.id = payment_events.student_id
      and (s.teacher_id = auth.uid() or s.app_user_id = auth.uid())
  )
);
