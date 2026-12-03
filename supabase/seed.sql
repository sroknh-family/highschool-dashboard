-- ============================================================
-- supabase/seed.sql
-- Optional sample data for testing the Class Manager app.
-- All records created here can be edited or deleted directly from /admin.
-- Does NOT touch app_users (Telegram accounts are managed via login/approvals).
-- ============================================================

insert into public.students (full_name, contact, active)
values
  ('Alice Nguyen', 'Parent: +1 555-0101', true),
  ('Ben Tran', 'Parent: +1 555-0102', true),
  ('Chloe Le', 'Parent: +1 555-0103', true),
  ('David Pham', 'Parent: +1 555-0104', false);

insert into public.payments (student_id, period, amount, paid_amount, currency, status, paid_at, note)
select
  id,
  date_trunc('month', current_date)::date,
  80,
  case
    when full_name = 'Alice Nguyen' then 80
    when full_name = 'Ben Tran' then 40
    else 0
  end,
  'USD',
  case
    when full_name = 'Alice Nguyen' then 'paid'
    when full_name = 'Ben Tran' then 'partial'
    else 'unpaid'
  end,
  case when full_name in ('Alice Nguyen', 'Ben Tran') then now() else null end,
  case
    when full_name = 'Ben Tran' then 'Paid half in cash; $40 remaining'
    else null
  end
from public.students
where full_name in ('Alice Nguyen', 'Ben Tran', 'Chloe Le')
on conflict (student_id, period) do nothing;

insert into public.announcements (title, body, category, pinned, published)
values
  ('Midterm Review Session This Saturday', 'Please bring your problem sets from Chapter 4 and 5. We will review past exam questions in Room 204.', 'exam', true, true),
  ('Class Moved to Room 204', 'For the rest of this month, we will meet in Room 204.', 'schedule', false, true);

insert into public.class_schedule (weekday, start_time, end_time, room)
values
  (2, '18:00', '19:30', 'Room 204'),
  (6, '09:00', '11:00', 'Room 204');
