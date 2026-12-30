// Service tools of the restaurant dashboard (migration 0009), hermetically:
// the real server actions, the real public API routes and the real email
// module against tests/helpers/fake-supabase.ts, with `resend` mocked.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { FakeDb, type Row } from '../helpers/fake-supabase';
import type { Booking, Closure, Restaurant } from '@/lib/types';

const db = new FakeDb();
let currentUserId: string | null = null;

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => db.asAdmin() }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: async () => db.asOwner(currentUserId ?? 'nobody'),
}));

class RedirectSignal extends Error {
  constructor(public to: string) {
    super(`redirect ${to}`);
  }
}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new RedirectSignal(to);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

type SendArgs = { from: string; to: string; subject: string; text: string };
const emailsSend = vi.fn(async (_args: SendArgs) => ({ data: { id: 'email' }, error: null }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: emailsSend };
  },
}));

const { POST: postBooking } = await import('@/app/api/public/bookings/route');
const { GET: getAvailability } = await import('@/app/api/public/availability/route');
const { saveSettings, setServiceStatus } = await import('@/app/actions');
const { addClosure, adjustBooking, deleteClosure, setOnlineBookings } = await import('@/app/service-actions');
const { onlineServices, realClosures, slotsForDate } = await import('@/lib/availability');
const { monthGrid } = await import('@/lib/service');
const { sendGuestReminder } = await import('@/lib/email');
const { reconfirmByToken } = await import('@/lib/reconfirm');

const APP_URL = 'http://localhost:3100';
// Frozen clock: Wednesday 2026-12-09, 10:00 in Lisbon (UTC in winter).
const NOW = new Date('2026-12-09T10:00:00Z');
const FRIDAY = '2026-12-11';
const XMAS_EVE = '2026-12-24';
const XMAS = '2026-12-25';

const OPEN = { open: '12:00', close: '23:30', closed: false };
const HOURS = Object.fromEntries(Array.from({ length: 7 }, (_, d) => [String(d), OPEN]));

let A: Row;
let B: Row;
let ownerA: Row;
let ownerB: Row;

function seed() {
  for (const t of Object.keys(db.tables)) db.tables[t] = [];
  const restaurant = (name: string, slug: string) =>
    db.seed('restaurants', {
      name,
      slug,
      timezone: 'Europe/Lisbon',
      slot_interval_minutes: 30,
      operating_hours: HOURS,
      default_max_covers: 20,
      language: 'pt',
    });
  A = restaurant('Casa Alpha', 'casa-alpha');
  B = restaurant('Bistro Beta', 'bistro-beta');
  ownerA = db.seed('owners', { id: randomUUID(), restaurant_id: A.id, email: 'a@example.test' });
  ownerB = db.seed('owners', { id: randomUUID(), restaurant_id: B.id, email: 'b@example.test' });
}

const booking = (restaurant: Row, over: Row = {}) =>
  db.seed('bookings', {
    restaurant_id: restaurant.id,
    guest_name: 'Ada Lovelace',
    guest_phone: '+351 910 000 000',
    guest_email: 'ada@example.test',
    party_size: 2,
    date: FRIDAY,
    time_slot: '20:00',
    ...over,
  }) as unknown as Booking;

const fresh = (id: string) => db.tables.bookings.find((b) => b.id === id) as unknown as Booking;

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

/** Run a form action and return where it redirected to. */
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (err) {
    if (err instanceof RedirectSignal) return decodeURIComponent(err.to);
    throw err;
  }
  throw new Error('expected a redirect');
}

const slotsOn = async (restaurantId: unknown, date: string) => {
  const res = await getAvailability(
    new NextRequest(new URL(`/api/public/availability?restaurant=${restaurantId}&date=${date}`, APP_URL))
  );
  return ((await res.json()).slots as { time: string }[]).map((s) => s.time);
};

const book = (restaurantId: unknown, date: string, time: string) =>
  postBooking(
    new NextRequest(new URL('/api/public/bookings', APP_URL), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        restaurant: restaurantId,
        date,
        time,
        partySize: 2,
        name: 'Ada Lovelace',
        phone: '+351 910 000 000',
        email: 'ada@example.test',
      }),
    })
  );

const settingsForm = (over: Record<string, string> = {}) => {
  const fields: Record<string, string> = {
    slotInterval: '30',
    defaultMaxCovers: '20',
    turnTime: '90',
    language: 'pt',
    timezone: 'Europe/Lisbon',
    lastBooking: '',
  };
  for (let d = 0; d < 7; d++) {
    fields[`open_${d}`] = '12:00';
    fields[`close_${d}`] = '23:30';
    fields[`open2_${d}`] = '';
    fields[`close2_${d}`] = '';
    fields[`cap_${d}`] = '';
  }
  return form({ ...fields, ...over });
};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  process.env.NEXT_PUBLIC_APP_URL = APP_URL;
  process.env.RESEND_API_KEY = 're_test';
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  seed();
  currentUserId = ownerA.id as string;
  emailsSend.mockClear();
});

describe('"left" on the day view', () => {
  it('marks a party as left, and a second tap clears it', async () => {
    const b = booking(A);
    await setServiceStatus(b.id, 'left', FRIDAY);
    expect(fresh(b.id).service_status).toBe('left');
    await setServiceStatus(b.id, 'left', FRIDAY);
    expect(fresh(b.id).service_status).toBeNull();
  });
});

describe('one-tap edits', () => {
  it('adds and removes a guest', async () => {
    const b = booking(A);
    await adjustBooking(b.id, 'party', 1);
    expect(fresh(b.id).party_size).toBe(3);
    await adjustBooking(b.id, 'party', -1);
    await adjustBooking(b.id, 'party', -1);
    expect(fresh(b.id).party_size).toBe(1);
  });
  it('never goes below one guest', async () => {
    const b = booking(A, { party_size: 1 });
    await adjustBooking(b.id, 'party', -1);
    expect(fresh(b.id).party_size).toBe(1);
  });
  it('moves the booking one slot earlier or later', async () => {
    const b = booking(A);
    await adjustBooking(b.id, 'time', 1);
    expect(fresh(b.id).time_slot).toBe('20:30:00');
    await adjustBooking(b.id, 'time', -1);
    await adjustBooking(b.id, 'time', -1);
    expect(fresh(b.id).time_slot).toBe('19:30:00');
  });
  it('does not push a booking past midnight', async () => {
    const b = booking(A, { time_slot: '23:45' });
    await adjustBooking(b.id, 'time', 1);
    expect(fresh(b.id).time_slot).toBe('23:45:00');
  });
  it('cannot touch another restaurant\'s booking', async () => {
    const theirs = booking(B);
    await adjustBooking(theirs.id, 'party', 1);
    await adjustBooking(theirs.id, 'time', 1);
    expect(fresh(theirs.id).party_size).toBe(2);
    expect(fresh(theirs.id).time_slot).toBe('20:00:00');
  });
});

describe('closed dates', () => {
  it('a whole-day closure takes the date off the widget and refuses a booking', async () => {
    expect((await slotsOn(A.id, XMAS)).length).toBeGreaterThan(0);
    const to = await redirectOf(() => addClosure(form({ start: XMAS, end: XMAS, service: 'all', note: 'Natal' })));
    expect(to).toBe('/settings?saved=1#closures');
    expect(db.tables.closures).toHaveLength(1);
    expect(db.tables.closures[0]).toMatchObject({ restaurant_id: A.id, start_date: XMAS, end_date: XMAS, service: 'all', note: 'Natal' });

    expect(await slotsOn(A.id, XMAS)).toEqual([]);
    const res = await book(A.id, XMAS, '20:00');
    expect(res.status).toBe(400);
    expect(db.tables.bookings).toHaveLength(0);
  });
  it('a dinner closure keeps lunch bookable', async () => {
    await redirectOf(() => addClosure(form({ start: XMAS_EVE, end: XMAS_EVE, service: 'dinner' })));
    const slots = await slotsOn(A.id, XMAS_EVE);
    expect(slots).toContain('13:00');
    expect(slots.at(-1)).toBe('16:30');
    expect((await book(A.id, XMAS_EVE, '13:00')).status).toBe(201);
    expect((await book(A.id, XMAS_EVE, '20:00')).status).toBe(400);
  });
  it('an empty end date closes just the start date', async () => {
    await redirectOf(() => addClosure(form({ start: XMAS, end: '', service: 'all' })));
    expect(db.tables.closures[0]).toMatchObject({ start_date: XMAS, end_date: XMAS });
  });
  it('covers every day of a range and nothing after it', async () => {
    await redirectOf(() => addClosure(form({ start: XMAS_EVE, end: '2026-12-26', service: 'all' })));
    expect(await slotsOn(A.id, XMAS)).toEqual([]);
    expect((await slotsOn(A.id, '2026-12-27')).length).toBeGreaterThan(0);
  });
  it('refuses an end date before the start date, in the owner\'s language', async () => {
    const to = await redirectOf(() => addClosure(form({ start: XMAS, end: XMAS_EVE, service: 'all' })));
    expect(to).toContain('/settings?error=Escolha uma data de início');
    expect(db.tables.closures).toHaveLength(0);
  });
  it('does not close another restaurant', async () => {
    await redirectOf(() => addClosure(form({ start: XMAS, end: XMAS, service: 'all' })));
    expect((await slotsOn(B.id, XMAS)).length).toBeGreaterThan(0);
  });
  it('removing a closure opens the date again; another owner cannot remove it', async () => {
    await redirectOf(() => addClosure(form({ start: XMAS, end: XMAS, service: 'all' })));
    const id = db.tables.closures[0].id as string;

    currentUserId = ownerB.id as string;
    await redirectOf(() => deleteClosure(id));
    expect(db.tables.closures).toHaveLength(1);

    currentUserId = ownerA.id as string;
    await redirectOf(() => deleteClosure(id));
    expect(db.tables.closures).toHaveLength(0);
    expect((await slotsOn(A.id, XMAS)).length).toBeGreaterThan(0);
  });
});

describe('online bookings closed for one service from the day view', () => {
  const closures = () => db.tables.closures as unknown as Closure[];
  const restaurantA = () => A as unknown as Restaurant;

  it('closing dinner takes the dinner times off the widget and leaves lunch', async () => {
    await setOnlineBookings(FRIDAY, 'dinner', false);
    expect(db.tables.closures).toHaveLength(1);
    expect(db.tables.closures[0]).toMatchObject({
      restaurant_id: A.id, start_date: FRIDAY, end_date: FRIDAY, service: 'dinner', online_only: true,
    });
    const slots = await slotsOn(A.id, FRIDAY);
    expect(slots).toContain('13:00');
    expect(slots.at(-1)).toBe('16:30');
    expect((await book(A.id, FRIDAY, '13:00')).status).toBe(201);
    expect((await book(A.id, FRIDAY, '20:00')).status).toBe(400);
  });
  it('closing lunch leaves dinner bookable', async () => {
    await setOnlineBookings(FRIDAY, 'lunch', false);
    const slots = await slotsOn(A.id, FRIDAY);
    expect(slots[0]).toBe('17:00');
    expect((await book(A.id, FRIDAY, '20:00')).status).toBe(201);
  });
  it('only that date and only that restaurant', async () => {
    await setOnlineBookings(FRIDAY, 'dinner', false);
    expect(await slotsOn(A.id, '2026-12-12')).toContain('20:00');
    expect(await slotsOn(B.id, FRIDAY)).toContain('20:00');
  });
  it('reopening brings the times back; a second tap never leaves two rows', async () => {
    await setOnlineBookings(FRIDAY, 'dinner', false);
    await setOnlineBookings(FRIDAY, 'dinner', false);
    expect(db.tables.closures).toHaveLength(1);
    await setOnlineBookings(FRIDAY, 'dinner', true);
    expect(db.tables.closures).toHaveLength(0);
    expect(await slotsOn(A.id, FRIDAY)).toContain('20:00');
  });
  it('another owner cannot reopen it', async () => {
    await setOnlineBookings(FRIDAY, 'dinner', false);
    currentUserId = ownerB.id as string;
    await setOnlineBookings(FRIDAY, 'dinner', true);
    expect(db.tables.closures.filter((c) => c.restaurant_id === A.id)).toHaveLength(1);
  });
  it('reopening does not remove a real closed date', async () => {
    await redirectOf(() => addClosure(form({ start: FRIDAY, end: FRIDAY, service: 'dinner' })));
    await setOnlineBookings(FRIDAY, 'dinner', true);
    expect(db.tables.closures).toHaveLength(1);
  });
  it('ignores a bad date or service', async () => {
    await setOnlineBookings('tomorrow', 'dinner', false);
    await setOnlineBookings(FRIDAY, 'all' as never, false);
    expect(db.tables.closures).toHaveLength(0);
  });
  it('the restaurant itself stays open: day view slots, month view and the closed dates list', async () => {
    await setOnlineBookings(FRIDAY, 'dinner', false);
    expect(realClosures(closures())).toHaveLength(0);
    expect(slotsForDate(restaurantA(), FRIDAY, realClosures(closures()))).toContain('20:00');
    const friday = monthGrid(restaurantA(), '2026-12', [], realClosures(closures())).find((d) => d.date === FRIDAY)!;
    expect(friday.closed).toBe(false);
    expect(friday.services.every((s) => !s.closed)).toBe(true);
  });
  it('the day view offers a switch per service and knows which one is closed online', async () => {
    expect(onlineServices(restaurantA(), FRIDAY, closures())).toEqual([
      { name: 'lunch', stopped: false },
      { name: 'dinner', stopped: false },
    ]);
    await setOnlineBookings(FRIDAY, 'dinner', false);
    expect(onlineServices(restaurantA(), FRIDAY, closures())).toEqual([
      { name: 'lunch', stopped: false },
      { name: 'dinner', stopped: true },
    ]);
  });
  it('no switch for a service that is really closed that day', async () => {
    await redirectOf(() => addClosure(form({ start: FRIDAY, end: FRIDAY, service: 'lunch' })));
    expect(onlineServices(restaurantA(), FRIDAY, closures())).toEqual([{ name: 'dinner', stopped: false }]);
  });
});

describe('settings: last booking and second service', () => {
  const saved = () => db.tables.restaurants.find((r) => r.id === A.id) as unknown as Restaurant;

  it('last booking 90 minutes before a 23:30 close makes 22:00 the last slot online', async () => {
    expect((await slotsOn(A.id, FRIDAY)).at(-1)).toBe('23:00');
    expect(await redirectOf(() => saveSettings(settingsForm({ lastBooking: '90' })))).toBe('/settings?saved=1');
    expect(saved().last_booking_minutes).toBe(90);
    expect((await slotsOn(A.id, FRIDAY)).at(-1)).toBe('22:00');
    expect((await book(A.id, FRIDAY, '22:30')).status).toBe(400);
    expect((await book(A.id, FRIDAY, '22:00')).status).toBe(201);
  });
  it('an empty last booking goes back to one slot before closing', async () => {
    await redirectOf(() => saveSettings(settingsForm({ lastBooking: '90' })));
    await redirectOf(() => saveSettings(settingsForm({ lastBooking: '' })));
    expect(saved().last_booking_minutes).toBeNull();
    expect((await slotsOn(A.id, FRIDAY)).at(-1)).toBe('23:00');
  });
  it('refuses a last booking outside 0–360 minutes', async () => {
    const to = await redirectOf(() => saveSettings(settingsForm({ lastBooking: '500' })));
    expect(to).toContain('/settings?error=');
    expect(saved().last_booking_minutes).toBeNull();
  });
  it('a second service on Friday: lunch, a break, then dinner', async () => {
    await redirectOf(() => saveSettings(settingsForm({ close_5: '15:00', open2_5: '19:00', close2_5: '23:00' })));
    expect(saved().operating_hours['5']).toEqual({ open: '12:00', close: '15:00', closed: false, open2: '19:00', close2: '23:00' });
    const slots = await slotsOn(A.id, FRIDAY);
    expect(slots).toContain('14:30');
    expect(slots).not.toContain('16:00');
    expect(slots).toContain('19:00');
    expect((await book(A.id, FRIDAY, '16:00')).status).toBe(400);
  });
  it('days without a second service stay one continuous service', async () => {
    await redirectOf(() => saveSettings(settingsForm({ close_5: '15:00', open2_5: '19:00', close2_5: '23:00' })));
    expect(saved().operating_hours['4']).toEqual({ open: '12:00', close: '23:30', closed: false });
  });
  it('refuses a second service that overlaps the first or is half filled', async () => {
    const overlap = await redirectOf(() => saveSettings(settingsForm({ open2_5: '19:00', close2_5: '23:45' })));
    expect(overlap).toContain('Sexta-feira');
    const half = await redirectOf(() => saveSettings(settingsForm({ close_5: '15:00', open2_5: '19:00' })));
    expect(half).toContain('/settings?error=');
    expect(saved().operating_hours['5']).toEqual(OPEN);
  });
});

describe('reminder email', () => {
  it('asks the guest to confirm, with the confirm link before the cancel link', async () => {
    const b = booking(A, { guest_lang: 'pt' });
    await sendGuestReminder(A as unknown as Restaurant, b);
    expect(emailsSend).toHaveBeenCalledTimes(1);
    const { to, text } = emailsSend.mock.calls[0][0];
    expect(to).toBe('ada@example.test');
    const confirm = `Continua a contar vir? Confirme com este link:\n${APP_URL}/confirm/${b.cancel_token}`;
    const cancel = `${APP_URL}/cancel/${b.cancel_token}`;
    expect(text).toContain(confirm);
    expect(text.indexOf(confirm)).toBeLessThan(text.indexOf(cancel));
  });
});

describe('guest reconfirmation', () => {
  it('stamps the booking once; a second press changes nothing', async () => {
    const b = booking(A);
    expect(await reconfirmByToken(b.cancel_token)).toBe(true);
    const at = fresh(b.id).reconfirmed_at;
    expect(at).toBe(NOW.toISOString());
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    expect(await reconfirmByToken(b.cancel_token)).toBe(false);
    expect(fresh(b.id).reconfirmed_at).toBe(at);
    vi.setSystemTime(NOW);
  });
  it('does nothing for a cancelled booking or an unknown token', async () => {
    const b = booking(A, { status: 'cancelled' });
    expect(await reconfirmByToken(b.cancel_token)).toBe(false);
    expect(fresh(b.id).reconfirmed_at).toBeNull();
    expect(await reconfirmByToken(randomUUID())).toBe(false);
  });
});
