-- =============================================================================
-- Stop online bookings for one service of one day (lunch or dinner), from the
-- day view: the restaurant is open and the team still books by hand, but the
-- widget offers no times for that service. Typical use: the service is full.
--
-- It is a closure that only the public booking API obeys. The day view, the
-- month view, takeaway orders and the "Closed dates" list in Settings ignore
-- rows with online_only = true.
--
-- Apply to STAGING first (tablefront-reservations-staging), then production.
-- =============================================================================

alter table public.closures
  add column if not exists online_only boolean not null default false;
