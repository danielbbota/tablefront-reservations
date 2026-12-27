-- =============================================================================
-- Customer base: one row per person per business, across table bookings,
-- appointments and stays.
--
--   customers              contact, VIP mark, private notes, block level
--   <table>.customer_id    set by a trigger from the contact typed in
--   customer_reservations  every reservation of a customer, one shape (view)
--   customer_stats         visits, no-shows, cancellations, last/next (view)
--
-- A person is recognised by the email, otherwise by the last 9 digits of the
-- phone number ("+351 912 345 678" and "912345678" are the same person).
-- Reservations with neither (walk-ins, most channel imports) have no customer.
--
-- Block level
--   warn     the team sees a warning on the reservation; nothing else changes
--   blocked  online reservations with that email OR phone are refused
--            (CUSTOMER_BLOCKED); the team can still add one by hand
--
-- Customers belong to one business. Nothing here is shared between tenants.
-- Group classes keep their own class_students and are not part of this.
--
-- 0012 because 0011 belongs to the Google listing (feature/google-reserve);
-- the two do not depend on each other.
--
-- Safe to run on a live database. Apply to STAGING first, then production.
-- =============================================================================

-- Last 9 digits of a phone number, or '' when it is not a phone number.
create or replace function public.customer_phone_key(p_phone text)
returns text
language sql
immutable
as $$
  select case
    when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 6
      then right(regexp_replace(p_phone, '\D', '', 'g'), 9)
    else ''
  end
$$;

-- Lower-cased email, or '' when it is not an email address.
create or replace function public.customer_email_key(p_email text)
returns text
language sql
immutable
as $$
  select case
    when position('@' in coalesce(p_email, '')) > 1 then lower(btrim(p_email))
    else ''
  end
$$;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null default '',
  phone text not null default '',
  email_key text generated always as (public.customer_email_key(email)) stored,
  phone_key text generated always as (public.customer_phone_key(phone)) stored,
  vip boolean not null default false,
  notes text check (length(notes) <= 2000),
  block_level text not null default 'none' check (block_level in ('none', 'warn', 'blocked')),
  block_reason text check (length(block_reason) <= 500),
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  check (email_key <> '' or phone_key <> '')
);

create unique index customers_email_idx
  on public.customers (restaurant_id, email_key) where email_key <> '';
create unique index customers_phone_idx
  on public.customers (restaurant_id, phone_key) where phone_key <> '';
create index customers_restaurant_idx on public.customers (restaurant_id, name);

alter table public.customers enable row level security;

create policy "owners manage own customers"
  on public.customers for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

-- ---------------------------------------------------------------------------
-- customer_id on every reservation table (tenant-scoped composite FK).
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column customer_id uuid,
  add constraint bookings_customer_fk
    foreign key (customer_id, restaurant_id)
    references public.customers (id, restaurant_id) on delete set null (customer_id);

alter table public.appointments
  add column customer_id uuid,
  add constraint appointments_customer_fk
    foreign key (customer_id, restaurant_id)
    references public.customers (id, restaurant_id) on delete set null (customer_id);

alter table public.stay_reservations
  add column customer_id uuid,
  add constraint stay_reservations_customer_fk
    foreign key (customer_id, restaurant_id)
    references public.customers (id, restaurant_id) on delete set null (customer_id);

create index bookings_customer_idx on public.bookings (customer_id) where customer_id is not null;
create index appointments_customer_idx on public.appointments (customer_id) where customer_id is not null;
create index stay_reservations_customer_idx on public.stay_reservations (customer_id) where customer_id is not null;

-- ---------------------------------------------------------------------------
-- Find the customer for a contact, creating one when there is none.
-- Email wins over phone when the two point at different people.
-- ---------------------------------------------------------------------------
create or replace function public.customer_for(
  p_restaurant_id uuid,
  p_name text,
  p_email text,
  p_phone text
)
returns public.customers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := public.customer_email_key(p_email);
  v_phone text := public.customer_phone_key(p_phone);
  v_row public.customers;
begin
  if v_email = '' and v_phone = '' then
    return null;
  end if;

  for i in 1..2 loop
    select * into v_row from public.customers c
    where c.restaurant_id = p_restaurant_id
      and ((v_email <> '' and c.email_key = v_email) or (v_phone <> '' and c.phone_key = v_phone))
    order by (v_email <> '' and c.email_key = v_email) desc, c.created_at
    limit 1;

    if found then
      -- Complete a contact the customer did not have yet, unless another
      -- customer of this business already owns it.
      if v_row.email_key = '' and v_email <> '' then
        update public.customers c set email = lower(btrim(p_email))
        where c.id = v_row.id
          and not exists (select 1 from public.customers o
                          where o.restaurant_id = p_restaurant_id and o.email_key = v_email)
        returning * into v_row;
      elsif v_row.phone_key = '' and v_phone <> '' then
        update public.customers c set phone = btrim(p_phone)
        where c.id = v_row.id
          and not exists (select 1 from public.customers o
                          where o.restaurant_id = p_restaurant_id and o.phone_key = v_phone)
        returning * into v_row;
      end if;
      if v_row.id is null then
        select * into v_row from public.customers c
        where c.restaurant_id = p_restaurant_id
          and ((v_email <> '' and c.email_key = v_email) or (v_phone <> '' and c.phone_key = v_phone))
        order by (v_email <> '' and c.email_key = v_email) desc, c.created_at
        limit 1;
      end if;
      return v_row;
    end if;

    -- Two guests booking at the same instant: the loser of the race finds the
    -- winner's row on the second pass.
    insert into public.customers (restaurant_id, name, email, phone)
    values (
      p_restaurant_id,
      left(coalesce(nullif(btrim(p_name), ''), '—'), 120),
      case when v_email <> '' then v_email else '' end,
      case when v_phone <> '' then btrim(p_phone) else '' end
    )
    on conflict do nothing
    returning * into v_row;
    if found then
      return v_row;
    end if;
  end loop;

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Trigger: link each reservation to its customer; refuse online reservations
-- from a blocked contact. One function for the three tables (same columns).
-- ---------------------------------------------------------------------------
create or replace function public.reservation_customer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.customers;
begin
  if tg_op = 'INSERT' and new.source = 'widget' and exists (
    select 1 from public.customers c
    where c.restaurant_id = new.restaurant_id
      and c.block_level = 'blocked'
      and ((c.email_key <> '' and c.email_key = public.customer_email_key(new.guest_email))
        or (c.phone_key <> '' and c.phone_key = public.customer_phone_key(new.guest_phone)))
  ) then
    raise exception 'CUSTOMER_BLOCKED' using errcode = 'P0001';
  end if;

  v_customer := public.customer_for(new.restaurant_id, new.guest_name, new.guest_email, new.guest_phone);
  new.customer_id := v_customer.id;
  return new;
end;
$$;

create trigger bookings_customer
  before insert or update of guest_email, guest_phone on public.bookings
  for each row execute function public.reservation_customer();

create trigger appointments_customer
  before insert or update of guest_email, guest_phone on public.appointments
  for each row execute function public.reservation_customer();

create trigger stay_reservations_customer
  before insert or update of guest_email, guest_phone on public.stay_reservations
  for each row execute function public.reservation_customer();

-- ---------------------------------------------------------------------------
-- Backfill: one customer per person who ever reserved, named as in their
-- latest reservation and dated from their first. Oldest first, so a contact
-- that joins two people ends up with the earliest customer.
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select restaurant_id, guest_name, guest_email, guest_phone, created_at from public.bookings
    union all
    select restaurant_id, guest_name, guest_email, guest_phone, created_at from public.appointments
    union all
    select restaurant_id, guest_name, guest_email, guest_phone, created_at from public.stay_reservations
    order by created_at
  loop
    perform public.customer_for(r.restaurant_id, r.guest_name, r.guest_email, r.guest_phone);
  end loop;
end $$;

update public.bookings b
  set customer_id = (public.customer_for(b.restaurant_id, b.guest_name, b.guest_email, b.guest_phone)).id
  where public.customer_email_key(b.guest_email) <> '' or public.customer_phone_key(b.guest_phone) <> '';
update public.appointments b
  set customer_id = (public.customer_for(b.restaurant_id, b.guest_name, b.guest_email, b.guest_phone)).id
  where public.customer_email_key(b.guest_email) <> '' or public.customer_phone_key(b.guest_phone) <> '';
update public.stay_reservations b
  set customer_id = (public.customer_for(b.restaurant_id, b.guest_name, b.guest_email, b.guest_phone)).id
  where public.customer_email_key(b.guest_email) <> '' or public.customer_phone_key(b.guest_phone) <> '';

-- A customer dates from their first reservation, not from this migration.
update public.customers c set created_at = f.first_at
from (
  select customer_id, min(created_at) as first_at from (
    select customer_id, created_at from public.bookings
    union all select customer_id, created_at from public.appointments
    union all select customer_id, created_at from public.stay_reservations
  ) x where customer_id is not null group by customer_id
) f
where f.customer_id = c.id and f.first_at < c.created_at;

-- ---------------------------------------------------------------------------
-- Views. security_invoker: they read through the caller's RLS, so an owner
-- only ever sees their own business.
-- ---------------------------------------------------------------------------
create view public.customer_reservations
with (security_invoker = true)
as
  select b.customer_id, b.restaurant_id, 'booking'::text as kind, b.id,
         b.date, b.time_slot as time, null::date as end_date,
         b.party_size as guests, null::text as label,
         b.status, (b.service_status = 'no_show') is true as no_show, b.source
  from public.bookings b
  union all
  select a.customer_id, a.restaurant_id, 'appointment', a.id,
         a.date, a.start_time, null,
         1, a.service_name,
         a.status, (a.service_status = 'no_show') is true, a.source
  from public.appointments a
  union all
  select s.customer_id, s.restaurant_id, 'stay', s.id,
         s.check_in, null, s.check_out,
         s.guests, null,
         s.status, (s.stay_status = 'no_show') is true, s.source
  from public.stay_reservations s;

-- A visit is a confirmed reservation up to today that was not a no-show.
create view public.customer_stats
with (security_invoker = true)
as
  select r.customer_id, r.restaurant_id,
         count(*) filter (where r.status = 'confirmed' and not r.no_show and r.date <= current_date)::int as visits,
         count(*) filter (where r.no_show)::int as no_shows,
         count(*) filter (where r.status = 'cancelled')::int as cancellations,
         count(*) filter (where r.status = 'confirmed' and r.date > current_date)::int as upcoming,
         max(r.date) filter (where r.status = 'confirmed' and not r.no_show and r.date <= current_date) as last_visit,
         min(r.date) filter (where r.status = 'confirmed' and r.date > current_date) as next_visit
  from public.customer_reservations r
  where r.customer_id is not null
  group by r.customer_id, r.restaurant_id;

revoke all on public.customer_reservations, public.customer_stats from anon;

-- ---------------------------------------------------------------------------
-- Erase a customer (a data-protection request): their past reservations stay
-- as numbers, without the name, contact or notes. Runs as the caller, so RLS
-- limits it to the owner's own business.
-- ---------------------------------------------------------------------------
create or replace function public.erase_customer(p_customer_id uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.customer_reservations r
    where r.customer_id = p_customer_id and r.status <> 'cancelled' and coalesce(r.end_date, r.date) >= current_date
  ) then
    raise exception 'CUSTOMER_HAS_UPCOMING' using errcode = 'P0001';
  end if;

  update public.bookings set guest_name = '—', guest_email = '', guest_phone = '', notes = null
    where customer_id = p_customer_id;
  update public.appointments set guest_name = '—', guest_email = '', guest_phone = '', notes = null
    where customer_id = p_customer_id;
  update public.stay_reservations set guest_name = '—', guest_email = '', guest_phone = '', notes = null
    where customer_id = p_customer_id;
  delete from public.customers where id = p_customer_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants. The SECURITY DEFINER functions are reached only through the
-- triggers (which run them as the table owner); nobody calls them directly.
-- ---------------------------------------------------------------------------
revoke execute on function public.customer_for(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.reservation_customer() from public, anon, authenticated;
grant execute on function public.customer_for(uuid, text, text, text) to service_role;

revoke execute on function public.erase_customer(uuid) from public, anon;
grant execute on function public.erase_customer(uuid) to authenticated, service_role;

revoke execute on function public.customer_phone_key(text) from public;
revoke execute on function public.customer_email_key(text) from public;
grant execute on function public.customer_phone_key(text) to anon, authenticated, service_role;
grant execute on function public.customer_email_key(text) to anon, authenticated, service_role;
