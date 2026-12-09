// The public classes API, exercised by calling the route handlers directly.
//
// Part 1: request validation. The Supabase client is mocked to throw, which
// proves invalid input is rejected BEFORE any database access.
// Part 2: the booking flow against a tiny in-memory stand-in for the tables
// the routes read, with book_class() scripted per test. (book_class itself is
// tested against a real Postgres in classes-db.test.ts.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const refuseDatabase = () => {
  throw new Error('database must not be touched for invalid input');
};
const createAdminClient = vi.fn<() => unknown>(refuseDatabase);
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient }));

const sendClassConfirmation = vi.fn(async () => {});
const sendClassWaitlisted = vi.fn(async () => {});
const sendClassNewStudentNotice = vi.fn(async () => {});
vi.mock('@/lib/classes/email', () => ({
  sendClassConfirmation,
  sendClassWaitlisted,
  sendClassNewStudentNotice,
}));

const { GET: timetable, OPTIONS: timetableOptions } = await import('@/app/api/public/classes/sessions/route');
const { POST: book, OPTIONS: bookOptions } = await import('@/app/api/public/classes/bookings/route');

const base = 'http://localhost:3100';
const get = (path: string) => new NextRequest(new URL(path, base));
const post = (body: unknown) =>
  new NextRequest(new URL('/api/public/classes/bookings', base), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const BUSINESS = '00000000-0000-4000-8000-000000000001';
const TYPE = '00000000-0000-4000-8000-0000000000a1';
const SOFIA = '00000000-0000-4000-8000-0000000000b1';
const S_OPEN = '00000000-0000-4000-8000-0000000000c1';
const S_FULL = '00000000-0000-4000-8000-0000000000c2';
const S_CANCELLED = '00000000-0000-4000-8000-0000000000c3';
const S_STARTED = '00000000-0000-4000-8000-0000000000c4';
const S_FAR = '00000000-0000-4000-8000-0000000000c5';

// Frozen clock: Wednesday 2026-10-21 10:00 UTC; the studio runs on UTC.
const TODAY = '2026-10-21';
const TOMORROW = '2026-10-22';

const valid = {
  restaurant: BUSINESS,
  session: S_OPEN,
  name: 'Ada',
  phone: '+351 900 000 000',
  email: 'ada@example.test',
};

type Row = Record<string, unknown>;
type Db = Record<string, Row[]>;
type RpcResult = { data: Row | null; error: { message: string } | null };

/** Just enough of the Supabase query builder for these routes. */
function fakeSupabase(db: Db, rpc: (name: string, args: Row) => RpcResult | number) {
  const calls: { name: string; args: Row }[] = [];
  function from(table: string) {
    let rows = [...(db[table] ?? [])];
    let limit = Infinity;
    const q: Record<string, unknown> = {};
    const filter = (fn: (r: Row) => boolean) => {
      rows = rows.filter(fn);
      return q;
    };
    Object.assign(q, {
      select: () => q,
      returns: () => q,
      order: () => q,
      limit: (n: number) => ((limit = n), q),
      eq: (c: string, v: unknown) => filter((r) => r[c] === v),
      neq: (c: string, v: unknown) => filter((r) => r[c] !== v),
      gte: (c: string, v: string) => filter((r) => String(r[c]) >= v),
      lte: (c: string, v: string) => filter((r) => String(r[c]) <= v),
      in: (c: string, v: unknown[]) => filter((r) => v.includes(r[c])),
      ilike: (c: string, v: string) => filter((r) => String(r[c]).toLowerCase() === v.toLowerCase()),
      single: async () => ({ data: rows[0] ?? null, error: rows[0] ? null : { message: 'not found' } }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) => resolve({ data: rows.slice(0, limit), error: null }),
    });
    return q;
  }
  return {
    calls,
    from,
    rpc: (name: string, args: Row) => {
      calls.push({ name, args });
      const out = rpc(name, args);
      const result = typeof out === 'number' ? { data: out, error: null } : out;
      return { single: async () => result, then: (resolve: (v: unknown) => unknown) => resolve(result) };
    },
  };
}

const session = (id: string, extra: Row = {}): Row => ({
  id,
  restaurant_id: BUSINESS,
  class_type_id: TYPE,
  schedule_id: null,
  staff_id: SOFIA,
  date: TOMORROW,
  start_time: '18:30:00',
  end_time: '19:25:00',
  capacity: 2,
  class_name: 'Pilates Reformer',
  color: '#b85c38',
  location: 'Sala 1',
  notes: null,
  status: 'scheduled',
  ...extra,
});

function seed(businessExtra: Row = {}): Db {
  return {
    restaurants: [
      {
        id: BUSINESS,
        name: 'Estúdio Maré',
        business_type: 'classes',
        language: 'pt',
        timezone: 'UTC',
        class_horizon_days: 14,
        class_booking_cutoff_minutes: 30,
        class_cancel_cutoff_minutes: 120,
        class_show_spots: true,
        ...businessExtra,
      },
    ],
    class_types: [{ id: TYPE, restaurant_id: BUSINESS, active: true, level: 'Intermédio', description: 'Máquinas' }],
    staff: [{ id: SOFIA, restaurant_id: BUSINESS, name: 'Sofia', active: true }],
    owners: [{ id: 'o1', restaurant_id: BUSINESS, email: 'owner@example.test' }],
    class_sessions: [
      session(S_OPEN),
      session(S_FULL, { start_time: '10:00:00', end_time: '10:55:00' }),
      session(S_CANCELLED, { status: 'cancelled' }),
      session(S_STARTED, { date: TODAY, start_time: '09:00:00', end_time: '09:55:00' }),
      session(S_FAR, { date: '2026-12-01' }),
    ],
    class_bookings: [
      { id: 'b1', restaurant_id: BUSINESS, session_id: S_OPEN, status: 'confirmed', is_new: false, guest_email: 'x@example.test', created_at: '2026-10-20T09:00:00Z' },
      { id: 'b2', restaurant_id: BUSINESS, session_id: S_FULL, status: 'confirmed', is_new: false, guest_email: 'y@example.test', created_at: '2026-10-20T09:00:00Z' },
      { id: 'b3', restaurant_id: BUSINESS, session_id: S_FULL, status: 'confirmed', is_new: true, guest_email: 'z@example.test', created_at: '2026-10-20T09:01:00Z' },
      { id: 'b4', restaurant_id: BUSINESS, session_id: S_FULL, status: 'waitlisted', is_new: false, guest_email: 'w@example.test', created_at: '2026-10-20T09:02:00Z' },
    ],
  };
}

const booked = (extra: Row = {}): RpcResult => ({
  data: {
    id: 'new',
    restaurant_id: BUSINESS,
    session_id: S_OPEN,
    status: 'confirmed',
    is_new: false,
    guest_name: 'Ada',
    guest_email: 'ada@example.test',
    created_at: '2026-10-21T10:00:00Z',
    ...extra,
  },
  error: null,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-21T10:00:00Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  createAdminClient.mockReset().mockImplementation(refuseDatabase);
  for (const m of [sendClassConfirmation, sendClassWaitlisted, sendClassNewStudentNotice]) m.mockClear();
});

describe('validation (no database access)', () => {
  it('answers CORS preflight', async () => {
    expect((await timetableOptions()).status).toBe(204);
    expect((await bookOptions()).status).toBe(204);
  });

  it('requires a business for the timetable', async () => {
    expect((await timetable(get('/api/public/classes/sessions'))).status).toBe(400);
  });

  it.each([
    ['broken JSON', '{'],
    ['no business', { ...valid, restaurant: '' }],
    ['a session that is not an id', { ...valid, session: 'abc' }],
    ['no name', { ...valid, name: ' ' }],
    ['no phone', { ...valid, phone: '' }],
    ['a bad email', { ...valid, email: 'ada@' }],
  ])('rejects %s', async (_label, body) => {
    const res = await book(post(body));
    expect(res.status).toBe(400);
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});

describe('timetable', () => {
  it('lists only bookable classes, with places left and no student data', async () => {
    const db = fakeSupabase(seed(), () => 0);
    createAdminClient.mockImplementation(() => db);
    const res = await timetable(get(`/api/public/classes/sessions?restaurant=${BUSINESS}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(db.calls[0]).toMatchObject({ name: 'ensure_class_sessions' });
    expect(body.sessions.map((s: Row) => s.id).sort()).toEqual([S_OPEN, S_FULL].sort());
    const open = body.sessions.find((s: Row) => s.id === S_OPEN);
    expect(open).toMatchObject({ state: 'open', spotsLeft: 1, capacity: 2, teacher: 'Sofia', time: '18:30', endTime: '19:25', durationMinutes: 55 });
    expect(body.sessions.find((s: Row) => s.id === S_FULL)).toMatchObject({ state: 'waitlist', spotsLeft: 0 });
    expect(JSON.stringify(body)).not.toContain('example.test');
  });

  it('keeps the numbers private when the studio hides them', async () => {
    createAdminClient.mockImplementation(() => fakeSupabase(seed({ class_show_spots: false }), () => 0));
    const body = await (await timetable(get(`/api/public/classes/sessions?restaurant=${BUSINESS}`))).json();
    expect(body.showSpots).toBe(false);
    expect(body.sessions[0]).toMatchObject({ spotsLeft: null, capacity: null });
  });

  it('does not exist for other kinds of business', async () => {
    createAdminClient.mockImplementation(() => fakeSupabase(seed({ business_type: 'appointments' }), () => 0));
    expect((await timetable(get(`/api/public/classes/sessions?restaurant=${BUSINESS}`))).status).toBe(404);
  });

  it('leaves out classes whose type was switched off', async () => {
    const data = seed();
    data.class_types[0].active = false;
    createAdminClient.mockImplementation(() => fakeSupabase(data, () => 0));
    const body = await (await timetable(get(`/api/public/classes/sessions?restaurant=${BUSINESS}`))).json();
    expect(body.sessions).toEqual([]);
  });
});

describe('booking', () => {
  it('books a place and emails the student, not the studio, for a returning student', async () => {
    const db = fakeSupabase(seed(), () => booked());
    createAdminClient.mockImplementation(() => db);
    const res = await book(post({ ...valid, lang: 'de' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.booking).toMatchObject({ status: 'confirmed', waitlistPosition: null, className: 'Pilates Reformer', date: TOMORROW, time: '18:30', teacher: 'Sofia' });
    expect(db.calls[0].args).toMatchObject({
      p_session_id: S_OPEN,
      p_source: 'widget',
      p_guest_lang: 'de',
      p_allow_waitlist: true,
      p_force: false,
      p_today: TODAY,
    });
    expect(sendClassConfirmation).toHaveBeenCalledTimes(1);
    expect(sendClassNewStudentNotice).not.toHaveBeenCalled();
  });

  it('tells the studio when the student is new', async () => {
    createAdminClient.mockImplementation(() => fakeSupabase(seed(), () => booked({ is_new: true })));
    expect((await book(post(valid))).status).toBe(201);
    expect(sendClassNewStudentNotice).toHaveBeenCalledTimes(1);
    expect(sendClassNewStudentNotice.mock.calls[0]).toContain('owner@example.test');
  });

  it('tells the studio only once when a new student books several classes', async () => {
    const data = seed();
    data.class_bookings.push({ id: 'earlier', restaurant_id: BUSINESS, session_id: S_FULL, status: 'confirmed', is_new: true, guest_email: 'Ada@example.test', created_at: '2026-10-21T09:00:00Z' });
    createAdminClient.mockImplementation(() => fakeSupabase(data, () => booked({ is_new: true })));
    expect((await book(post(valid))).status).toBe(201);
    expect(sendClassNewStudentNotice).not.toHaveBeenCalled();
  });

  it('puts the student on the waiting list of a full class and says where they stand', async () => {
    const data = seed();
    data.class_bookings.push({ id: 'new', restaurant_id: BUSINESS, session_id: S_FULL, status: 'waitlisted', is_new: false, guest_email: 'ada@example.test', created_at: '2026-10-21T10:00:00Z' });
    createAdminClient.mockImplementation(() =>
      fakeSupabase(data, () => booked({ session_id: S_FULL, status: 'waitlisted' }))
    );
    const res = await book(post({ ...valid, session: S_FULL }));
    expect(res.status).toBe(201);
    expect((await res.json()).booking).toMatchObject({ status: 'waitlisted', waitlistPosition: 2 });
    expect(sendClassWaitlisted).toHaveBeenCalledTimes(1);
    expect(sendClassConfirmation).not.toHaveBeenCalled();
  });

  it.each([
    ['CLASS_FULL', 'CLASS_FULL'],
    ['ALREADY_BOOKED', 'ALREADY_BOOKED'],
    ['SESSION_CANCELLED', 'SESSION_CANCELLED'],
  ])('maps the database refusal %s to a 409', async (message, code) => {
    createAdminClient.mockImplementation(() => fakeSupabase(seed(), () => ({ data: null, error: { message } })));
    const res = await book(post(valid));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe(code);
    expect(sendClassConfirmation).not.toHaveBeenCalled();
  });

  it.each([
    ['a cancelled class', S_CANCELLED, 'SESSION_CANCELLED'],
    ['a class that already started', S_STARTED, 'BOOKING_CLOSED'],
    ['a class beyond the booking horizon', S_FAR, 'BOOKING_CLOSED'],
  ])('refuses %s without calling book_class', async (_label, id, code) => {
    const db = fakeSupabase(seed(), () => booked());
    createAdminClient.mockImplementation(() => db);
    const res = await book(post({ ...valid, session: id }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe(code);
    expect(db.calls).toEqual([]);
  });

  it('does not find classes of another business or of a switched-off type', async () => {
    const other = seed();
    other.class_sessions[0].restaurant_id = '00000000-0000-4000-8000-000000000002';
    createAdminClient.mockImplementation(() => fakeSupabase(other, () => booked()));
    expect((await book(post(valid))).status).toBe(404);

    const off = seed();
    off.class_types[0].active = false;
    createAdminClient.mockImplementation(() => fakeSupabase(off, () => booked()));
    expect((await book(post(valid))).status).toBe(404);
  });
});
