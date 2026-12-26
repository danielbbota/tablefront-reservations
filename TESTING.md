# Testing

Four layers, one rule: **nothing ever runs against production.** Every layer that
touches Supabase reads its target from `TEST_SUPABASE_*` and refuses to start
when that target is the production project (or the project `.env.local` points
at). Unit tests never touch the network at all.

| Script | Tool | Needs staging? | What it covers |
|---|---|---|---|
| `npm test` | Vitest | integration part does | unit + integration |
| `npm run test:unit` | Vitest | no | pure logic: availability/capacity math, i18n, CORS, request validation of the public API, the staging guard itself, and the hermetic booking-flow lock-in (`booking-flow.test.ts`, see below) |
| `npm run test:integration` | Vitest | yes | the public widget API route handlers against staging: config, availability, booking creation, atomic cover cap (incl. a concurrency race), tenant scoping; plus the booking-flow lock-in with real owners, RLS and the real `create_widget_booking()` (`booking-flow.test.ts`); plus the stays and appointments public APIs with the real `create_stay_reservation()` / `create_appointment()` (`verticals.test.ts`: prices, overlaps, back-to-back stays, buffers, time off, races for the same dates / slot, RLS for the owner) |
| `npm run test:e2e` | Playwright | yes | the real app in Chromium: owner login/logout, dashboard redirects, manual bookings + cancel/re-confirm, the embedded guest widget end to end, admin API, CORS over HTTP; and for stays and appointments (`stays.spec.ts`, `appointments.spec.ts`): the owner's own dashboard and menu, adding a unit / service, a guest booking through the embedded widget, double-booking refused in the dashboard, guest cancellation by link, the iCal export |
| `npm run test:rls` | node:test + SQL | yes | Row Level Security tenant isolation (see `tests/rls/README.md`) |
| `npm run test:all` | all of the above | yes | unit → integration → rls → e2e |

Also: `npm run test:watch` (unit tests in watch mode) and
`npm run test:e2e:ui` (Playwright UI mode).

## One-time setup

```bash
npm ci
npx playwright install chromium        # e2e only
cp .env.test.example .env.test         # then edit
```

`.env.test` (gitignored) holds the **staging** project:

```
TEST_SUPABASE_URL=https://zbzrbodraecmihzdvvot.supabase.co
TEST_SUPABASE_ANON_KEY=...            # optional locally, see below
TEST_SUPABASE_SERVICE_ROLE_KEY=...    # optional locally, see below
```

Keys: if you leave them empty and the Supabase CLI is logged in
(`supabase login`), the runners fetch them in-process from the Management API
for the project in `TEST_SUPABASE_URL` and keep them in memory only. Fill them
in to skip that (and in CI, where there is no CLI).

Never copy values from `.env.local` into `.env.test`: `.env.local` is the live
project, and the guard rejects its ref anyway.

## The staging guard

`tests/helpers/staging.ts` is imported by the Vitest integration setup, the
Playwright config and the RLS runner. Before any test runs it:

1. requires `TEST_SUPABASE_URL` and parses the project ref out of it;
2. refuses if the ref is the production project (`ybwedhnnygefeywdswep`, plus
   anything in `TEST_SUPABASE_PRODUCTION_REFS`);
3. refuses if the ref equals the one in `.env.local` (override with
   `TEST_SUPABASE_ALLOW_ENV_LOCAL_REF=1` only if `.env.local` really is staging);
4. if the Supabase CLI is available and can see the project, refuses unless the
   project name contains "staging".

Refusals exit before a single request is made. `tests/unit/staging-guard.test.ts`
covers the guard itself.

## Layer by layer

### Unit (`tests/unit`)

Plain Vitest, `environment: node`, `@/` resolves to `src/`, `server-only` is
stubbed. Route handlers are called directly with a `NextRequest`; the Supabase
client is mocked to prove invalid input is rejected before any DB access.
Time-dependent code uses `vi.useFakeTimers()`.

`tests/unit/booking-flow.test.ts` locks in how booking works today, end to end
but hermetically: the real booking and availability route handlers, the real
`createManualBooking` / `saveSettings` server actions and the real email module
run against `tests/helpers/fake-supabase.ts`, an in-memory PostgREST fake that
mirrors the schema (defaults, CHECKs, unique indexes, `time` normalisation,
calendar-date validation), the RLS policies (`db.asOwner(userId)` vs
`db.asAdmin()`) and the body of `create_widget_booking()` from migration 0003.
The `resend` package is mocked, so the test asserts on the exact `to`, subject
and body Resend would have been given. The clock is frozen at 2026-10-21.
It covers: a guest booking with every field; rejection at the slot cap; owner
caps per weekday/slot (including Settings round trips) and the manual override;
tenant scoping; the confirmation and owner emails.

#### Database behaviour without a database server

`tests/helpers/pglite.ts` applies every file in `supabase/migrations` to PGlite
(PostgreSQL compiled to WebAssembly, in-process) with the Supabase roles,
default privileges and `auth.uid()` stubbed. Two unit files use it, so they run
in `npm run test:unit` with no network:

- `verticals-db.test.ts` – migration 0006 itself: `create_stay_reservation()` /
  `create_appointment()` (overlaps, back-to-back stays, buffers, payment holds
  and their expiry), EXECUTE grants per role, RLS per tenant, composite foreign
  keys across tenants, the `business_type` guard, feed cascades.
- `payments-flow.test.ts` – online payment end to end: the real booking routes
  and the real Stripe webhook against that schema through
  `scripts/local/supabase.mjs`, with only Stripe's HTTP API and the Resend SDK
  faked. Hold → Checkout for the server-computed amount on the business's own
  account → signed webhook → confirmed + emails once; expiry, Stripe failure,
  replay, live-mode and "not connected yet" paths.

- `customers-db.test.ts` – migration 0012 (customer base): one customer per
  email or phone across tables, appointments and stays, the stats view, the
  online block, tenant isolation and erase on request.
- `menu-db.test.ts` – migration 0010 (editable menu): defaults and CHECKs, a
  dish cannot sit in another restaurant's section, RLS per tenant, nothing for
  `anon`, cascades. `menu.test.ts` covers the rest without a database:
  translations and fallbacks, photo paths, what the website gets, the public
  `/api/public/menu` route and the photo upload route (owner only, real image
  bytes only, own folder, bucket created on first use).

The other new unit files are pure logic or request validation:
`stays-pricing-availability`, `stays-ical` (parsing, sync planning, export),
`stays-sync` (which feed URLs the server will fetch), `stays-api-validation`,
`payments`, and `appointments-slots` / `-api-validation` / `-actions` / `-email`.

Not covered by an automated test yet: the stays and appointments dashboards and
widgets in a browser (the Playwright suite still only drives the restaurant
product), and a real Stripe test-mode round trip.

### Integration (`tests/integration`)

`tests/integration/setup.ts` runs first in every file: it resolves the staging
target and exports it to the variables the app reads
(`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, …), with a dummy
Resend key so no email is ever sent. Each file creates its own throwaway
restaurant (`slug = test-int-<run>`) and deletes it in `afterAll`; leftovers
older than one hour from crashed runs are swept on the next run. Files run one
at a time (`fileParallelism: false`).

`tests/integration/booking-flow.test.ts` is the staging counterpart of the unit
lock-in: two restaurants, each with a real Auth owner
(`createFixtureOwner`, email `int-owner-<run>@example.test`, swept after an
hour like the restaurants), the real `create_widget_booking()` function, real
RLS through `ownerClient()` (anon key + password sign-in, exactly what the
dashboard's cookie client is), and the `resend` package mocked so the guest and
owner emails can be inspected. Every test books its own time slot so tests
never share covers.

`tests/integration/menu.test.ts` covers the editable menu (migration 0010): the
owner builds a menu under real RLS, cannot touch another restaurant, a visitor
reads nothing from the tables, and a photo makes the real round trip through
Supabase Storage (uploaded by the route, served publicly, shown on the public
menu, removed afterwards).

### Expected failures (`it.fails`)

Where today's behaviour is wrong, the booking-flow files contain the test for
the **correct** behaviour marked `it.fails`, with the AUDIT.md item in a
comment above it. Vitest counts them as "expected fail" while the bug exists;
once a fix lands the test starts passing, Vitest reports it as failed, and the
marker must be removed. Current set (2026-10-21):

| Test | AUDIT.md | Where |
|---|---|---|
| Impossible calendar date (`2026-11-31`) is refused with 400, not 500 | L1 | unit + integration (integration skips itself when no such date falls inside the 60-day window) |
| Off-grid confirmed covers count toward the slot window they fall into | M3 | unit (availability) + integration (availability and the function) |
| With `NEXT_PUBLIC_APP_URL` unset the cancel link must not point at production | L9 | unit |

### End to end (`tests/e2e`)

`playwright.config.ts` starts `next dev -p 3100` with the staging credentials
injected through the environment (Next never overrides variables that are
already set, so `.env.local` is ignored). It never reuses a running server:
your usual `npm run dev` on :3000 is on the live project.

`global-setup.ts` creates one restaurant + one owner on staging and records
them in `tests/e2e/.state/fixture.json` (gitignored); `global-teardown.ts`
deletes both. Specs:

- `auth.spec.ts` – redirects, wrong password, login, `/login` bounce, sign out
- `bookings.spec.ts` – add a manual booking, see it listed, cancel, re-confirm;
  server-side validation errors
- `widget.spec.ts` – `widget.js` embedded on a foreign-origin host page: pick a
  date, see 20 slots, book for 3, see the confirmation, availability drops by 3
- `public-api.spec.ts` – CORS and validation over real HTTP, admin/cron locked
- `admin-api.spec.ts` – create a restaurant + owner through `/api/admin/restaurants`

To test an app you started yourself (with staging credentials!), set
`E2E_BASE_URL=http://localhost:3100` and, for the admin test,
`E2E_ADMIN_SECRET` to that app's `ADMIN_SECRET`.

Failure artifacts (traces, screenshots) land in `test-results/`; open a trace
with `npx playwright show-trace test-results/<...>/trace.zip`.

### RLS (`tests/rls`)

Unchanged in scope, now wired to the same `TEST_SUPABASE_URL` guard. It runs SQL
through the logged-in Supabase CLI (`supabase db query --linked --project-ref …`),
so it needs `supabase login` but no database password. Details and the table of
checks: `tests/rls/README.md`.

It runs two SQL files: `tenant_isolation.sql` (the restaurant product) and
`verticals_isolation.sql` (every table and function added for stays and
appointments in migration 0006).

**State on staging (2026-11-11):** migrations 0001–0006 are applied and every
check passes. The nine checks that were red until then (`create_widget_booking()`
executable by `anon`/`authenticated`, cross-tenant `zone_id` / `booking_id` /
`table_id`) were closed by `supabase/migrations/0005_tenant_isolation_fixes.sql`.

## Continuous integration

`.github/workflows/test-unit.yml` runs `tsc --noEmit` and `npm run test:unit` on
every push and pull request to `week/platform-hardening` (Node 22, `npm ci`). It
needs no secrets. Integration, RLS and e2e stay local on purpose: they need the
staging service-role key and the Supabase CLI; if you later want them in CI, add
`TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY` and
`TEST_SUPABASE_SERVICE_ROLE_KEY` as repository secrets and add a job with
`npx playwright install --with-deps chromium`.

## Troubleshooting

- **"Refusing to run tests: TEST_SUPABASE_URL is not set"** – create `.env.test`
  from `.env.test.example`.
- **"… is the PRODUCTION project"** – you pointed `TEST_SUPABASE_URL` at the live
  project. Use staging.
- **`next dev` never comes up / `Timed out waiting … webServer`** – this checkout
  lives in iCloud Drive; if iCloud has evicted `node_modules` (files show as
  `dataless` in `ls -lO`), every module read becomes a download. `npm ci`
  re-materialises them. Also delete a stale `.next/dev/lock` left by a killed
  dev server.
- **Leftover fixtures on staging** – rows with slugs `test-int-*`, `test-e2e-*`,
  `rls-test-*` and users `int-owner-*@example.test` / `e2e-owner-*@example.test` /
  `rls-test-owner-*@example.test` are test fixtures; every runner sweeps ones
  older than an hour.
