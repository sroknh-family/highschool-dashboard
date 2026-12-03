-- ============================================================
-- supabase/seed.sql
-- Optional sample data for testing the Class Manager app.
-- All records created here can be edited or deleted directly from /admin.
-- Does NOT touch app_users (Telegram accounts are managed via login/approvals).
-- ============================================================

with inserted_students as (
  insert into public.students (full_name, contact, active)
  values
    ('Alice Nguyen', 'Parent: +1 555-0101', true),
    ('Ben Tran', 'Parent: +1 555-0102', true),
    ('Chloe Le', 'Parent: +1 555-0103', true),
    ('David Pham', 'Parent: +1 555-0104', false)
  returning id, full_name
),
inserted_session as (
  insert into public.class_sessions (session_date, topic)
  values (current_date, 'Quadratics & Problem Solving')
  on conflict (session_date) do update set topic = excluded.topic
  returning id
)
insert into public.attendance (session_id, student_id, status)
select
  s.id,
  st.id,
  case
    when st.full_name = 'Chloe Le' then 'late'
    else 'present'
  end
from inserted_session s
cross join inserted_students st
where st.full_name <> 'David Pham'
on conflict (session_id, student_id) do nothing;

insert into public.payments (student_id, period, amount, currency, status, paid_at, note)
select
  id,
  date_trunc('month', current_date)::date,
  80,
  'USD',
  case when full_name in ('Alice Nguyen', 'Ben Tran') then 'paid' else 'unpaid' end,
  case when full_name in ('Alice Nguyen', 'Ben Tran') then now() else null end,
  case when full_name = 'Ben Tran' then 'Bank transfer' else null end
from public.students
where full_name in ('Alice Nguyen', 'Ben Tran', 'Chloe Le')
on conflict (student_id, period) do nothing;

insert into public.announcements (title, body, pinned, published)
values
  ('Midterm Review Session This Saturday', 'Please bring your problem sets from Chapter 4 and 5. We will review past exam questions in Room 204.', true, true),
  ('Class Moved to Room 204', 'For the rest of this month, we will meet in Room 204.', false, true);

insert into public.class_schedule (weekday, start_time, end_time, room)
values
  (2, '18:00', '19:30', 'Room 204'),
  (6, '09:00', '11:00', 'Room 204');
