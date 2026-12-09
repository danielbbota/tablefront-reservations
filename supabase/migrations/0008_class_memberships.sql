-- =============================================================================
-- 0008 — Classes: students, monthly fees and fixed weekly places.
--
-- Back-office only. Nothing here is ever shown to a student and no money
-- moves through the platform: the studio just records who owes what and who
-- has paid (cash, MB Way, transfer …).
--
--   class_plans        the studio's monthly plans: "2x por semana — 45 €"
--   class_students     one row per person: contact, plan, fee, notes
--   class_payments     "the fee of month M was paid on day D by method X"
--   class_enrollments  a student's fixed weekly place in a timetable slot;
--                      they are booked into every future session of it
--
-- Until now a "student" only existed as the contact typed into each booking.
-- From here every booking with an email or a phone also has a class_students
-- row (trigger below + backfill), recognised by the same rule the dashboard
-- already used: email first, otherwise the phone's digits.
--
-- Safe to run on a live database. Same rules as 0005–0007: SECURITY DEFINER
-- functions go to service_role only, child rows carry composite tenant FKs.
-- =============================================================================

alter table public.restaurants
  -- Monthly fees are due by this day of the month; after it they are overdue.
  add column class_fee_due_day int not null default 8
    check (class_fee_due_day between 1 and 28);

-- "e:<email>" or "p:<digits>" — how one person is recognised across bookings.
create or replace function public.class_student_key(p_email text, p_phone text)
returns text
language sql
immutable
as $$
  select case
    when lower(btrim(coalesce(p_email, ''))) <> '' then 'e:' || lower(btrim(p_email))
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 6
      then 'p:' || regexp_replace(p_phone, '\D', '', 'g')
    else null
  end
$$;

-- ---------------------------------------------------------------------------
-- class_plans
-- ---------------------------------------------------------------------------
create table public.class_plans (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  price_cents int not null check (price_cents between 0 and 10000000),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id)
);

create index class_plans_restaurant_idx on public.class_plans (restaurant_id);

-- ---------------------------------------------------------------------------
-- class_students
-- fee_cents overrides the plan's price for this one student (discount, family).
-- No plan and no fee = no monthly fee (drop-in students, trial classes).
-- Fees count from the month of member_since.
-- ---------------------------------------------------------------------------
create table public.class_students (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null default '',
  phone text not null default '',
  match_key text generated always as (public.class_student_key(email, phone)) stored,
  plan_id uuid,
  fee_cents int check (fee_cents between 0 and 10000000),
  member_since date,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (plan_id, restaurant_id)
    references public.class_plans (id, restaurant_id) on delete set null (plan_id)
);

create index class_students_restaurant_idx on public.class_students (restaurant_id);
create unique index class_students_key_idx
  on public.class_students (restaurant_id, match_key) where match_key is not null;

-- ---------------------------------------------------------------------------
-- class_payments — one per student per month (month = its first day).
-- ---------------------------------------------------------------------------
create table public.class_payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  student_id uuid not null,
  month date not null check (extract(day from month) = 1),
  amount_cents int not null check (amount_cents between 0 and 10000000),
  paid_on date not null,
  method text not null default 'cash'
    check (method in ('cash', 'mbway', 'transfer', 'card', 'other')),
  note text,
  created_at timestamptz not null default now(),
  unique (student_id, month),
  foreign key (student_id, restaurant_id)
    references public.class_students (id, restaurant_id) on delete cascade
);

create index class_payments_restaurant_month_idx on public.class_payments (restaurant_id, month);

-- ---------------------------------------------------------------------------
-- class_enrollments — a fixed weekly place.
-- ---------------------------------------------------------------------------
create table public.class_enrollments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  student_id uuid not null,
  schedule_id uuid not null,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (student_id, schedule_id),
  foreign key (student_id, restaurant_id)
    references public.class_students (id, restaurant_id) on delete cascade,
  foreign key (schedule_id, restaurant_id)
    references public.class_schedules (id, restaurant_id) on delete cascade
);

create index class_enrollments_restaurant_idx on public.class_enrollments (restaurant_id);
create index class_enrollments_schedule_idx on public.class_enrollments (schedule_id);

-- Which fixed place a booking came from. Kept on cancelled bookings too: that
-- is how "this student skips next Tuesday" survives the next generation run.
alter table public.class_bookings
  add column enrollment_id uuid,
  add constraint class_bookings_enrollment_fk
    foreign key (enrollment_id, restaurant_id)
    references public.class_enrollments (id, restaurant_id) on delete set null (enrollment_id);

create index class_bookings_enrollment_idx on public.class_bookings (enrollment_id)
  where enrollment_id is not null;

-- =============================================================================
-- Row Level Security — owners only; nothing is readable by anon.
-- =============================================================================
alter table public.class_plans enable row level security;
alter table public.class_students enable row level security;
alter table public.class_payments enable row level security;
alter table public.class_enrollments enable row level security;

create policy "owners manage own class plans"
  on public.class_plans for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

create policy "owners manage own class students"
  on public.class_students for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

create policy "owners manage own class payments"
  on public.class_payments for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

create policy "owners manage own class enrollments"
  on public.class_enrollments for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

-- =============================================================================
-- Every booking with a contact gets a student record.
-- =============================================================================
create or replace function public.class_booking_student()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.class_student_key(new.guest_email, new.guest_phone) is not null then
    insert into public.class_students (restaurant_id, name, email, phone)
    values (new.restaurant_id, btrim(new.guest_name), btrim(new.guest_email), btrim(new.guest_phone))
    on conflict (restaurant_id, match_key) where match_key is not null do nothing;
  end if;
  return new;
end;
$$;

create trigger class_bookings_student
  after insert on public.class_bookings
  for each row execute function public.class_booking_student();

-- Backfill: one student per person who ever booked, named as in their latest booking.
insert into public.class_students (restaurant_id, name, email, phone, created_at)
select distinct on (b.restaurant_id, public.class_student_key(b.guest_email, b.guest_phone))
       b.restaurant_id, btrim(b.guest_name), btrim(b.guest_email), btrim(b.guest_phone), min(b.created_at) over w
from public.class_bookings b
where public.class_student_key(b.guest_email, b.guest_phone) is not null
window w as (partition by b.restaurant_id, public.class_student_key(b.guest_email, b.guest_phone))
order by b.restaurant_id, public.class_student_key(b.guest_email, b.guest_phone), b.created_at desc
on conflict (restaurant_id, match_key) where match_key is not null do nothing;

-- =============================================================================
-- Fixed weekly places → bookings.
-- For every scheduled session from today (the studio's own date) inside
-- [p_from, p_to], each student with a fixed place in its timetable slot gets
-- a confirmed booking — once. A booking that came from the fixed place and
-- was cancelled is not recreated, and a student who already booked that
-- session themselves is left alone. Fixed students are placed even when the
-- class is full: the studio promised them the place. Returns bookings added.
-- =============================================================================
create or replace function public.apply_class_enrollments(
  p_restaurant_id uuid,
  p_from date,
  p_to date
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
  v_today date;
  v_lang text;
begin
  select (now() at time zone r.timezone)::date,
         case when r.language in ('en', 'pt', 'de', 'fr') then r.language else 'en' end
    into v_today, v_lang
  from public.restaurants r where r.id = p_restaurant_id;
  if not found then
    return 0;
  end if;

  insert into public.class_bookings
    (restaurant_id, session_id, guest_name, guest_phone, guest_email,
     status, source, guest_lang, is_new, enrollment_id)
  select e.restaurant_id, s.id, st.name, st.phone, st.email,
         'confirmed', 'manual', v_lang, false, e.id
  from public.class_enrollments e
  join public.class_students st on st.id = e.student_id and st.active
  join public.class_sessions s
    on s.schedule_id = e.schedule_id and s.restaurant_id = e.restaurant_id
  where e.restaurant_id = p_restaurant_id
    and s.status = 'scheduled'
    and s.date between greatest(p_from, v_today, e.created_at::date) and p_to
    and not exists (
      select 1 from public.class_bookings b
      where b.session_id = s.id
        and (b.enrollment_id = e.id
             or (b.status in ('confirmed', 'waitlisted')
                 and st.match_key is not null
                 and public.class_student_key(b.guest_email, b.guest_phone) = st.match_key))
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ensure_class_sessions now also seats the fixed students, so every caller
-- (dashboard, website timetable, nightly cron) keeps both up to date.
create or replace function public.ensure_class_sessions(
  p_restaurant_id uuid,
  p_from date,
  p_to date
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if p_to < p_from or p_to - p_from > 120 then
    raise exception 'INVALID_RANGE' using errcode = 'P0001';
  end if;

  insert into public.class_sessions
    (restaurant_id, class_type_id, schedule_id, staff_id, date, start_time, end_time,
     capacity, class_name, color, location)
  select s.restaurant_id, s.class_type_id, s.id, s.staff_id, d::date, s.start_time,
         s.start_time + make_interval(mins => t.duration_minutes),
         coalesce(s.capacity, t.capacity), t.name, t.color, s.location
  from public.class_schedules s
  join public.class_types t on t.id = s.class_type_id
  cross join generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  where s.restaurant_id = p_restaurant_id
    and s.active
    and t.active
    and extract(dow from d)::int = s.day_of_week
    and d::date >= s.start_date
    and (s.end_date is null or d::date <= s.end_date)
    -- A class may not run past midnight (`time` would wrap around).
    and extract(epoch from s.start_time) / 60 + t.duration_minutes < 1440
  on conflict (schedule_id, date) do nothing;

  get diagnostics v_count = row_count;
  perform public.apply_class_enrollments(p_restaurant_id, p_from, p_to);
  return v_count;
end;
$$;

revoke execute on function public.class_booking_student() from public, anon, authenticated;
revoke execute on function public.apply_class_enrollments(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.apply_class_enrollments(uuid, date, date) to service_role;
revoke execute on function public.ensure_class_sessions(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.ensure_class_sessions(uuid, date, date) to service_role;

-- ---------------------------------------------------------------------------
-- Verification after applying:
--   select count(*) from public.class_students;   -> one per person who booked
--   select proname, proacl from pg_proc
--     where proname in ('apply_class_enrollments', 'ensure_class_sessions', 'class_booking_student');
--     -> no "=X/" PUBLIC entry
-- ---------------------------------------------------------------------------
