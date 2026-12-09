-- =============================================================================
-- Service polish for the restaurant product:
--   * "left" service status (the party is gone, the table is free again)
--   * reconfirmation by the guest from the reminder email
--   * last booking time: how long before closing the last table is taken
--   * closures: dates (or one service of a date) when nothing can be booked
--
-- A second service on the same day (lunch + dinner with a break) needs no
-- schema change: it lives in restaurants.operating_hours as open2 / close2.
--
-- Apply to STAGING first (tablefront-reservations-staging), then production.
-- =============================================================================

alter table public.bookings
  drop constraint if exists bookings_service_status_check;
alter table public.bookings
  add constraint bookings_service_status_check
    check (service_status in ('arrived', 'seated', 'left', 'no_show'));

alter table public.bookings
  add column if not exists reconfirmed_at timestamptz;

-- NULL keeps the old rule: the last table is one slot before closing.
alter table public.restaurants
  add column if not exists last_booking_minutes int
    check (last_booking_minutes between 0 and 360);

create table if not exists public.closures (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  start_date date not null,
  end_date date not null,
  service text not null default 'all' check (service in ('all', 'lunch', 'dinner')),
  note text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index if not exists closures_restaurant_dates_idx
  on public.closures (restaurant_id, start_date, end_date);

-- RLS: same tenant isolation as everything else. The public widget API reads
-- closures with the service-role key; anon has no access.
alter table public.closures enable row level security;

drop policy if exists "owners manage own closures" on public.closures;
create policy "owners manage own closures"
  on public.closures for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());
