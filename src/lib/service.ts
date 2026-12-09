import { dayOfWeek, normalizeSlot, periodsFor, serviceOf } from './availability';
import type { Booking, Closure, Restaurant, ServiceName } from './types';

/**
 * Pure helpers for the restaurant service tools: guest history badges, the
 * month view and the monthly numbers. No database access here.
 */

/** One key per guest: the phone's digits, or else the lower-cased email. */
export function guestKeys(guest: { guest_phone?: string | null; guest_email?: string | null }): string[] {
  const keys: string[] = [];
  const digits = (guest.guest_phone ?? '').replace(/\D/g, '');
  // Short strings are not a phone number (walk-ins are saved with "" or "-").
  if (digits.length >= 6) keys.push(`p:${digits}`);
  const email = (guest.guest_email ?? '').trim().toLowerCase();
  if (email.includes('@')) keys.push(`e:${email}`);
  return keys;
}

type HistoryRow = Pick<Booking, 'id' | 'guest_phone' | 'guest_email' | 'status' | 'service_status' | 'date'>;

/**
 * How many times each of `bookings` came before its own date: earlier
 * confirmed bookings by the same phone or email that were not a no-show.
 * `null` for a guest with no phone and no email (a walk-in): unknown.
 */
export function priorVisits(
  bookings: Pick<Booking, 'id' | 'guest_phone' | 'guest_email' | 'date'>[],
  history: HistoryRow[]
): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const b of bookings) {
    const keys = guestKeys(b);
    if (!keys.length) {
      out.set(b.id, null);
      continue;
    }
    const seen = new Set<string>();
    for (const h of history) {
      if (h.id === b.id || h.date >= b.date) continue;
      if (h.status !== 'confirmed' || h.service_status === 'no_show') continue;
      if (guestKeys(h).some((k) => keys.includes(k))) seen.add(h.id);
    }
    out.set(b.id, seen.size);
  }
  return out;
}

export type MonthStats = { covers: number; bookings: number; noShows: number; cancellations: number };

/** A month's numbers: confirmed bookings and covers, no-shows and cancellations. */
export function monthStats(rows: Pick<Booking, 'party_size' | 'status' | 'service_status'>[]): MonthStats {
  const stats: MonthStats = { covers: 0, bookings: 0, noShows: 0, cancellations: 0 };
  for (const r of rows) {
    if (r.status === 'cancelled') stats.cancellations++;
    else if (r.service_status === 'no_show') stats.noShows++;
    else {
      stats.bookings++;
      stats.covers += r.party_size;
    }
  }
  return stats;
}

export type MonthDay = {
  date: string;
  day: number;
  inMonth: boolean;
  /** Which services this weekday has, in order; empty when the day is closed. */
  services: { name: ServiceName; covers: number; closed: boolean }[];
  /** Closed all day: by the weekly hours or by a closure. */
  closed: boolean;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** First and last day (inclusive) of the Monday-first grid for a YYYY-MM month. */
export function monthGridRange(month: string): { first: string; last: string; monthStart: string; monthEnd: string } {
  const [y, m] = month.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 0));
  const first = new Date(start);
  first.setUTCDate(first.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const last = new Date(end);
  last.setUTCDate(last.getUTCDate() + ((7 - end.getUTCDay()) % 7));
  return { first: iso(first), last: iso(last), monthStart: iso(start), monthEnd: iso(end) };
}

/** YYYY-MM shifted by a number of months. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The month view: one cell per day of the grid, covers split by lunch and dinner. */
export function monthGrid(
  restaurant: Restaurant,
  month: string,
  bookings: Pick<Booking, 'date' | 'time_slot' | 'party_size' | 'status'>[],
  closures: Closure[]
): MonthDay[] {
  const { first, last, monthStart, monthEnd } = monthGridRange(month);
  const days: MonthDay[] = [];
  for (let d = new Date(first + 'T00:00:00Z'); iso(d) <= last; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = iso(d);
    const hours = restaurant.operating_hours[String(dayOfWeek(date))];
    const periods = periodsFor(hours);
    const names = new Set<ServiceName>();
    for (const p of periods) {
      const hhmm = (min: number) =>
        `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
      names.add(serviceOf(hours, hhmm(p.open)));
      // One continuous service that runs into the evening is lunch and dinner.
      names.add(serviceOf(hours, hhmm(Math.max(p.open, p.close - 1))));
    }
    const dayBookings = bookings.filter((b) => b.date === date && b.status === 'confirmed');
    // A booking outside today's hours (made by hand) still counts somewhere.
    for (const b of dayBookings) names.add(serviceOf(hours, normalizeSlot(b.time_slot)));
    const wholeDay = closures.some((c) => c.service === 'all' && c.start_date <= date && date <= c.end_date);
    const services = (['lunch', 'dinner'] as ServiceName[])
      .filter((n) => names.has(n))
      .map((name) => ({
        name,
        covers: dayBookings
          .filter((b) => serviceOf(hours, normalizeSlot(b.time_slot)) === name)
          .reduce((s, b) => s + b.party_size, 0),
        closed:
          wholeDay ||
          closures.some((c) => c.service === name && c.start_date <= date && date <= c.end_date),
      }));
    days.push({
      date,
      day: d.getUTCDate(),
      inMonth: date >= monthStart && date <= monthEnd,
      services,
      closed: wholeDay || periods.length === 0 || (services.length > 0 && services.every((s) => s.closed)),
    });
  }
  return days;
}
