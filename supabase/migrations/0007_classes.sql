-- =============================================================================
-- 0007 — Group classes.
--
-- A fourth product on the same tenant table: studios and gyms that teach
-- group classes (yoga, pilates, dance, crossfit, swimming …).
--
--   class_types      what is taught: name, duration, default capacity
--   class_schedules  the weekly timetable: "Pilates, Mondays 18:00, with Ana"
--   class_sessions   one concrete class on one date (generated from the
--                    timetable, or added by hand as a one-off)
--   class_bookings   one student's place in a session: confirmed or on the
--                    waiting list
--
-- A 'classes' business also keeps the whole appointments product (services,
-- staff, appointments) for one-to-one sessions: teachers are rows of
-- public.staff, shared by both.
--
-- No online payment here: the product only controls how many students are in
-- each class and tells the studio when somebody new is coming.
--
-- Safe to run on a live database: nothing changes for existing businesses.
-- Same two rules as 0005/0006: SECURITY DEFINER functions are granted to
-- service_role only, and every child row is tied to its parent's tenant with
-- a composite foreign key.
-- =============================================================================

alter table public.restaurants
  drop constraint restaurants_business_type_check;
alter table public.restaurants
  add constraint restaurants_business_type_check
    check (business_type in ('restaurant', 'stays', 'appointments', 'classes'));

alter table public.restaurants
  -- How many days ahead students can book a class.
  add column class_horizon_days int not null default 14
    check (class_horizon_days between 1 and 90),
  -- Online booking closes this many minutes before the class starts.
  add column class_booking_cutoff_minutes int not null default 0
    check (class_booking_cutoff_minutes between 0 and 1440),
  -- Students can cancel online until this many minutes before the class.
  add column class_cancel_cutoff_minutes int not null default 120
    check (class_cancel_cutoff_minutes between 0 and 10080),
  -- Show "3 places left" on the website (off = only "available" / "full").
  add column class_show_spots boolean not null default true;

-- ---------------------------------------------------------------------------
-- class_types
-- ---------------------------------------------------------------------------
create table public.class_types (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text,
  level text,
  duration_minutes int not null default 60 check (duration_minutes between 5 and 480),
  capacity int not null default 10 check (capacity between 1 and 500),
  color text not null default '#c9954a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id)
);

create index class_types_restaurant_idx on public.class_types (restaurant_id);

-- ---------------------------------------------------------------------------
-- class_schedules — one weekly slot. day_of_week: 0 = Sunday … 6 = Saturday.
-- capacity null = the class type's capacity. end_date is inclusive.
-- ---------------------------------------------------------------------------
create table public.class_schedules (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  class_type_id uuid not null,
  staff_id uuid,
  day_of_week int not null check (day_of_week between 0 and 6),
  start_time time not null,
  capacity int check (capacity between 1 and 500),
  location text,
  start_date date not null default current_date,
  end_date date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  unique (id, restaurant_id),
  foreign key (class_type_id, restaurant_id)
    references public.class_types (id, restaurant_id) on delete cascade,
  foreign key (staff_id, restaurant_id)
    references public.staff (id, restaurant_id) on delete set null (staff_id)
);

create index class_schedules_restaurant_idx on public.class_schedules (restaurant_id);

-- ---------------------------------------------------------------------------
-- class_sessions — class_name is a snapshot, so renaming or deleting a class
-- type never rewrites history. A session made from the timetable keeps its
-- schedule_id; (schedule_id, date) is unique so generating twice is harmless.
-- ---------------------------------------------------------------------------
create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  class_type_id uuid,
  schedule_id uuid,
  staff_id uuid,
  date date not null,
  start_time time not null,
  end_time time not null,
  capacity int not null check (capacity between 1 and 500),
  class_name text not null check (length(btrim(class_name)) between 1 and 120),
  color text not null default '#c9954a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  location text,
  notes text,
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled')),
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  unique (id, restaurant_id),
  unique (schedule_id, date),
  foreign key (class_type_id, restaurant_id)
    references public.class_types (id, restaurant_id) on delete set null (class_type_id),
  foreign key (schedule_id, restaurant_id)
    references public.class_schedules (id, restaurant_id) on delete set null (schedule_id),
  foreign key (staff_id, restaurant_id)
    references public.staff (id, restaurant_id) on delete set null (staff_id)
);

create index class_sessions_restaurant_date_idx
  on public.class_sessions (restaurant_id, date, start_time);
create index class_sessions_staff_date_idx on public.class_sessions (staff_id, date);

-- ---------------------------------------------------------------------------
-- class_bookings — is_new is decided when the place is booked: the student
-- (matched by email or phone) has never attended anything at this business.
-- ---------------------------------------------------------------------------
create table public.class_bookings (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  session_id uuid not null,
  guest_name text not null check (length(btrim(guest_name)) between 1 and 120),
  guest_phone text not null default '',
  guest_email text not null default '',
  notes text,
  status text not null default 'confirmed'
    check (status in ('confirmed', 'waitlisted', 'cancelled')),
  source text not null default 'widget' check (source in ('widget', 'manual')),
  attendance text check (attendance in ('attended', 'no_show')),
  is_new boolean not null default false,
  -- Set when the student moved from the waiting list into the class.
  promoted_at timestamptz,
  guest_lang text not null default 'en' check (guest_lang in ('en', 'pt', 'de', 'fr')),
  cancel_token uuid not null default gen_random_uuid(),
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (session_id, restaurant_id)
    references public.class_sessions (id, restaurant_id) on delete cascade
);

create index class_bookings_session_idx on public.class_bookings (session_id, status);
create index class_bookings_restaurant_idx on public.class_bookings (restaurant_id, created_at);
create index class_bookings_email_idx on public.class_bookings (restaurant_id, lower(guest_email));
create unique index class_bookings_cancel_token_idx on public.class_bookings (cancel_token);

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.class_types enable row level security;
alter table public.class_schedules enable row level security;
alter table public.class_sessions enable row level security;
alter table public.class_bookings enable row level security;

create policy "owners manage own class types"
  on public.class_types for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

create policy "owners manage own class schedules"
  on public.class_schedules for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

create policy "owners manage own class sessions"
  on public.class_sessions for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

create policy "owners manage own class bookings"
  on public.class_bookings for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

-- =============================================================================
-- Functions (service role only)
-- =============================================================================

-- Turn the weekly timetable into concrete sessions for [p_from, p_to].
-- Idempotent: a (schedule, date) that already has a session is left alone,
-- including one the studio cancelled or edited. Returns how many were added.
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
  return v_count;
end;
$$;

-- Book one place in a session. One advisory lock per session serialises
-- concurrent students, so a class can never go over its capacity.
--   full + p_allow_waitlist  -> the student joins the waiting list
--   full + p_force           -> the studio adds them anyway (manual, over capacity)
--   full otherwise           -> CLASS_FULL
-- The same email cannot hold two live places in one session (ALREADY_BOOKED).
-- p_today is today's date in the business's timezone (for is_new).
create or replace function public.book_class(
  p_restaurant_id uuid,
  p_session_id uuid,
  p_guest_name text,
  p_guest_phone text,
  p_guest_email text,
  p_notes text,
  p_source text,
  p_guest_lang text,
  p_allow_waitlist boolean,
  p_force boolean,
  p_today date
)
returns public.class_bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_row public.class_bookings;
  v_taken int;
  v_status text;
  v_email text := lower(btrim(coalesce(p_guest_email, '')));
  v_phone text := regexp_replace(coalesce(p_guest_phone, ''), '\D', '', 'g');
  v_has_contact boolean;
  v_known boolean;
begin
  perform pg_advisory_xact_lock(hashtext('class:' || p_session_id::text));

  select * into v_session from public.class_sessions
  where id = p_session_id and restaurant_id = p_restaurant_id;
  if not found then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_session.status <> 'scheduled' then
    raise exception 'SESSION_CANCELLED' using errcode = 'P0001';
  end if;

  if v_email <> '' and exists (
    select 1 from public.class_bookings b
    where b.session_id = p_session_id
      and b.status in ('confirmed', 'waitlisted')
      and lower(b.guest_email) = v_email
  ) then
    raise exception 'ALREADY_BOOKED' using errcode = 'P0001';
  end if;

  select count(*) into v_taken from public.class_bookings b
  where b.session_id = p_session_id and b.status = 'confirmed';

  if v_taken < v_session.capacity or coalesce(p_force, false) then
    v_status := 'confirmed';
  elsif coalesce(p_allow_waitlist, false) then
    v_status := 'waitlisted';
  else
    raise exception 'CLASS_FULL' using errcode = 'P0001';
  end if;

  -- New = we can recognise the student (email or phone) and they never came:
  -- no earlier class they were confirmed in and did not miss, and no earlier
  -- one-to-one appointment.
  v_has_contact := v_email <> '' or length(v_phone) >= 6;
  v_known := exists (
    select 1
    from public.class_bookings b
    join public.class_sessions s on s.id = b.session_id
    where b.restaurant_id = p_restaurant_id
      and b.status = 'confirmed'
      and b.attendance is distinct from 'no_show'
      and s.status = 'scheduled'
      and s.date < p_today
      and ((v_email <> '' and lower(b.guest_email) = v_email)
           or (length(v_phone) >= 6
               and regexp_replace(b.guest_phone, '\D', '', 'g') = v_phone))
  ) or exists (
    select 1 from public.appointments a
    where a.restaurant_id = p_restaurant_id
      and a.status = 'confirmed'
      and a.service_status is distinct from 'no_show'
      and a.date < p_today
      and ((v_email <> '' and lower(a.guest_email) = v_email)
           or (length(v_phone) >= 6
               and regexp_replace(a.guest_phone, '\D', '', 'g') = v_phone))
  );

  insert into public.class_bookings
    (restaurant_id, session_id, guest_name, guest_phone, guest_email, notes,
     status, source, guest_lang, is_new)
  values
    (p_restaurant_id, p_session_id, btrim(p_guest_name), coalesce(btrim(p_guest_phone), ''),
     coalesce(btrim(p_guest_email), ''), p_notes,
     v_status,
     case when p_source = 'manual' then 'manual' else 'widget' end,
     case when p_guest_lang in ('en', 'pt', 'de', 'fr') then p_guest_lang else 'en' end,
     v_has_contact and not v_known)
  returning * into v_row;

  return v_row;
end;
$$;

-- Fill free places from the waiting list, oldest first. Called after a
-- cancellation or a capacity increase. Returns the students who got in, so
-- the caller can email them.
create or replace function public.promote_class_waitlist(
  p_restaurant_id uuid,
  p_session_id uuid
)
returns setof public.class_bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.class_sessions;
  v_free int;
begin
  perform pg_advisory_xact_lock(hashtext('class:' || p_session_id::text));

  select * into v_session from public.class_sessions
  where id = p_session_id and restaurant_id = p_restaurant_id;
  if not found or v_session.status <> 'scheduled' then
    return;
  end if;

  select v_session.capacity - count(*) into v_free from public.class_bookings b
  where b.session_id = p_session_id and b.status = 'confirmed';
  if v_free <= 0 then
    return;
  end if;

  return query
    update public.class_bookings b
    set status = 'confirmed', promoted_at = now()
    where b.id in (
      select w.id from public.class_bookings w
      where w.session_id = p_session_id and w.status = 'waitlisted'
      order by w.created_at, w.id
      limit v_free
    )
    returning b.*;
end;
$$;

-- PostgreSQL grants EXECUTE on new functions to PUBLIC; take it back.
revoke execute on function public.ensure_class_sessions(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.ensure_class_sessions(uuid, date, date) to service_role;

revoke execute on function public.book_class(
  uuid, uuid, text, text, text, text, text, text, boolean, boolean, date
) from public, anon, authenticated;
grant execute on function public.book_class(
  uuid, uuid, text, text, text, text, text, text, boolean, boolean, date
) to service_role;

revoke execute on function public.promote_class_waitlist(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.promote_class_waitlist(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Verification after applying:
--   select business_type, count(*) from public.restaurants group by 1;
--     -> unchanged
--   select proname, proacl from pg_proc
--     where proname in ('ensure_class_sessions', 'book_class', 'promote_class_waitlist');
--     -> no "=X/" PUBLIC entry, service_role=X present
-- ---------------------------------------------------------------------------
