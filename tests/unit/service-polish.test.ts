// Pure logic added with migration 0009: second service, last booking time,
// closures, lunch/dinner, guest history, the month view and monthly numbers.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { availabilityForDate, isClosed, periodsFor, serviceOf, slotsForDate } from '@/lib/availability';
import { guestKeys, monthGrid, monthGridRange, monthStats, priorVisits, shiftMonth } from '@/lib/service';
import type { Closure, Restaurant } from '@/lib/types';

const CONTINUOUS = { open: '12:00', close: '23:30', closed: false };
const SPLIT = { open: '12:00', close: '15:00', closed: false, open2: '19:00', close2: '23:00' };

const restaurant = (over: Partial<Restaurant> = {}): Restaurant => ({
  id: 'r1',
  name: 'Test',
  slug: 'test',
  timezone: 'UTC',
  slot_interval_minutes: 30,
  operating_hours: {
    '0': { open: '12:00', close: '15:00', closed: true },
    '1': CONTINUOUS, // Monday
    '2': SPLIT, // Tuesday
    '3': CONTINUOUS,
    '4': CONTINUOUS,
    '5': CONTINUOUS,
    '6': { open: '18:00', close: '22:00', closed: false },
  },
  default_max_covers: 20,
  language: 'en',
  turn_time_minutes: 90,
  brand: {},
  created_at: '2026-01-01T00:00:00Z',
  ...over,
});

const closure = (over: Partial<Closure>): Closure => ({
  id: 'c',
  restaurant_id: 'r1',
  start_date: '2026-12-24',
  end_date: '2026-12-24',
  service: 'all',
  note: null,
  ...over,
});

const MON = '2026-12-07';
const TUE = '2026-12-08';
const SAT = '2026-12-12';
const SUN = '2026-12-13';

afterEach(() => vi.useRealTimers());

describe('services of a day', () => {
  it('one period by default, two when open2/close2 are set, none when closed', () => {
    expect(periodsFor(CONTINUOUS)).toEqual([{ open: 720, close: 1410 }]);
    expect(periodsFor(SPLIT)).toEqual([
      { open: 720, close: 900 },
      { open: 1140, close: 1380 },
    ]);
    expect(periodsFor({ ...SPLIT, closed: true })).toEqual([]);
    expect(periodsFor(undefined)).toEqual([]);
  });
  it('ignores a half-filled or backwards second service', () => {
    expect(periodsFor({ ...CONTINUOUS, open2: '19:00' })).toHaveLength(1);
    expect(periodsFor({ ...CONTINUOUS, open2: '23:00', close2: '19:00' })).toHaveLength(1);
  });
  it('splits a continuous day into lunch and dinner at 17:00', () => {
    expect(serviceOf(CONTINUOUS, '16:45')).toBe('lunch');
    expect(serviceOf(CONTINUOUS, '17:00')).toBe('dinner');
  });
  it('with two services the second one is dinner, whatever the hour', () => {
    const early = { open: '11:00', close: '13:00', closed: false, open2: '15:00', close2: '18:00' };
    expect(serviceOf(early, '12:30')).toBe('lunch');
    expect(serviceOf(early, '15:00')).toBe('dinner');
  });
});

describe('slotsForDate', () => {
  it('offers both services of a split day and nothing in the break', () => {
    const slots = slotsForDate(restaurant(), TUE);
    expect(slots[0]).toBe('12:00');
    expect(slots).toContain('14:30');
    expect(slots).not.toContain('15:00');
    expect(slots).not.toContain('17:00');
    expect(slots).toContain('19:00');
    expect(slots.at(-1)).toBe('22:30');
  });
  it('keeps the old rule (one slot before closing) without a last booking time', () => {
    expect(slotsForDate(restaurant(), MON).at(-1)).toBe('23:00');
  });
  it('stops at the last booking time: 90 minutes before a 23:30 close is 22:00', () => {
    const slots = slotsForDate(restaurant({ last_booking_minutes: 90 }), MON);
    expect(slots.at(-1)).toBe('22:00');
    expect(slots[0]).toBe('12:00');
  });
  it('applies the last booking time to each service of a split day', () => {
    const slots = slotsForDate(restaurant({ last_booking_minutes: 60 }), TUE);
    expect(slots).toContain('14:00');
    expect(slots).not.toContain('14:30');
    expect(slots.at(-1)).toBe('22:00');
  });
  it('0 minutes lets guests book right up to closing time', () => {
    expect(slotsForDate(restaurant({ last_booking_minutes: 0 }), SAT).at(-1)).toBe('22:00');
  });
  it('a whole-day closure removes every slot', () => {
    expect(slotsForDate(restaurant(), MON, [closure({ start_date: MON, end_date: TUE })])).toEqual([]);
    expect(slotsForDate(restaurant(), TUE, [closure({ start_date: MON, end_date: TUE })])).toEqual([]);
  });
  it('a closure for another date changes nothing', () => {
    expect(slotsForDate(restaurant(), MON, [closure({})])).toEqual(slotsForDate(restaurant(), MON));
  });
  it('a dinner-only closure keeps lunch bookable', () => {
    const slots = slotsForDate(restaurant(), MON, [closure({ start_date: MON, end_date: MON, service: 'dinner' })]);
    expect(slots[0]).toBe('12:00');
    expect(slots.at(-1)).toBe('16:30');
  });
  it('a lunch-only closure keeps dinner bookable', () => {
    const slots = slotsForDate(restaurant(), TUE, [closure({ start_date: TUE, end_date: TUE, service: 'lunch' })]);
    expect(slots[0]).toBe('19:00');
  });
});

describe('isClosed', () => {
  const dinner = [closure({ service: 'dinner' })];
  it('a service closure does not close the whole day', () => {
    expect(isClosed(dinner, '2026-12-24')).toBe(false);
    expect(isClosed(dinner, '2026-12-24', 'dinner')).toBe(true);
    expect(isClosed(dinner, '2026-12-24', 'lunch')).toBe(false);
  });
  it('a whole-day closure closes every service, on every day of its range', () => {
    const range = [closure({ start_date: '2026-12-24', end_date: '2026-12-26' })];
    expect(isClosed(range, '2026-12-25')).toBe(true);
    expect(isClosed(range, '2026-12-26', 'lunch')).toBe(true);
    expect(isClosed(range, '2026-12-27')).toBe(false);
  });
});

describe('availabilityForDate with closures', () => {
  it('returns no slots on a closed date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const closed = [closure({ start_date: MON, end_date: MON })];
    expect(availabilityForDate(restaurant(), [], MON, new Map(), closed)).toEqual([]);
    expect(availabilityForDate(restaurant(), [], MON, new Map()).length).toBeGreaterThan(0);
  });
});

describe('guest history', () => {
  const past = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    guest_phone: '+351 912 000 111',
    guest_email: 'ana@example.test',
    status: 'confirmed' as const,
    service_status: null,
    date: '2026-11-01',
    ...over,
  });
  const tonight = { id: 'now', guest_phone: '+351912000111', guest_email: '', date: '2026-12-09' };

  it('matches a phone however it was typed, and an email whatever its case', () => {
    expect(guestKeys({ guest_phone: '+351 912-000 111' })).toEqual(['p:351912000111']);
    expect(guestKeys({ guest_email: ' Ana@Example.Test ' })).toEqual(['e:ana@example.test']);
    expect(guestKeys({ guest_phone: '-', guest_email: '' })).toEqual([]);
  });
  it('a guest with no earlier booking is on a first visit', () => {
    expect(priorVisits([tonight], []).get('now')).toBe(0);
  });
  it('counts earlier confirmed bookings by the same phone or the same email', () => {
    const history = [
      past('a'),
      past('b', { guest_phone: '', date: '2026-10-01' }), // email only: someone else's phone
      past('c', { guest_phone: '+351 999 999 999', guest_email: 'other@example.test' }),
    ];
    expect(priorVisits([tonight], history).get('now')).toBe(1);
    expect(priorVisits([{ ...tonight, guest_email: 'ana@example.test' }], history).get('now')).toBe(2);
  });
  it('ignores cancellations, no-shows, the booking itself and anything not before its date', () => {
    const history = [
      past('x', { status: 'cancelled' }),
      past('y', { service_status: 'no_show' }),
      past('now'),
      past('z', { date: '2026-12-09' }),
      past('later', { date: '2026-12-20' }),
    ];
    expect(priorVisits([tonight], history).get('now')).toBe(0);
  });
  it('is unknown (null) for a walk-in with no phone and no email', () => {
    expect(priorVisits([{ id: 'w', guest_phone: '', guest_email: '', date: '2026-12-09' }], [past('a')]).get('w')).toBeNull();
  });
});

describe('monthly numbers', () => {
  it('counts covers and bookings that held, no-shows and cancellations apart', () => {
    expect(
      monthStats([
        { party_size: 2, status: 'confirmed', service_status: null },
        { party_size: 4, status: 'confirmed', service_status: 'left' },
        { party_size: 6, status: 'confirmed', service_status: 'no_show' },
        { party_size: 3, status: 'cancelled', service_status: null },
      ])
    ).toEqual({ covers: 6, bookings: 2, noShows: 1, cancellations: 1 });
  });
});

describe('month view', () => {
  it('builds a Monday-first grid that covers the whole month', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday.
    expect(monthGridRange('2026-12')).toEqual({
      first: '2026-11-30',
      last: '2027-01-03',
      monthStart: '2026-12-01',
      monthEnd: '2026-12-31',
    });
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
  it('splits covers by lunch and dinner and leaves out cancelled bookings', () => {
    const grid = monthGrid(
      restaurant(),
      '2026-12',
      [
        { date: MON, time_slot: '13:00:00', party_size: 4, status: 'confirmed' },
        { date: MON, time_slot: '20:00:00', party_size: 2, status: 'confirmed' },
        { date: MON, time_slot: '20:30:00', party_size: 5, status: 'confirmed' },
        { date: MON, time_slot: '21:00:00', party_size: 8, status: 'cancelled' },
      ],
      []
    );
    expect(grid).toHaveLength(35);
    const monday = grid.find((d) => d.date === MON)!;
    expect(monday.services).toEqual([
      { name: 'lunch', covers: 4, closed: false },
      { name: 'dinner', covers: 7, closed: false },
    ]);
    expect(monday.closed).toBe(false);
    expect(grid[0].inMonth).toBe(false);
  });
  it('shows only the services a weekday has, and marks the weekly day off', () => {
    const grid = monthGrid(restaurant(), '2026-12', [], []);
    expect(grid.find((d) => d.date === SAT)!.services.map((s) => s.name)).toEqual(['dinner']);
    const sunday = grid.find((d) => d.date === SUN)!;
    expect(sunday.closed).toBe(true);
    expect(sunday.services).toEqual([]);
  });
  it('marks closures: the whole day, or one service only', () => {
    const grid = monthGrid(restaurant(), '2026-12', [], [
      closure({ start_date: '2026-12-25', end_date: '2026-12-25' }),
      closure({ start_date: '2026-12-24', end_date: '2026-12-24', service: 'dinner' }),
    ]);
    expect(grid.find((d) => d.date === '2026-12-25')!.closed).toBe(true);
    const eve = grid.find((d) => d.date === '2026-12-24')!;
    expect(eve.closed).toBe(false);
    expect(eve.services).toEqual([
      { name: 'lunch', covers: 0, closed: false },
      { name: 'dinner', covers: 0, closed: true },
    ]);
  });
});
