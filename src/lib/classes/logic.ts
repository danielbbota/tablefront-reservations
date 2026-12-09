import { toMinutes } from '../availability';
import type { ClassBooking, ClassSession, ClassSettings } from '../types';

/**
 * Rules of the group-classes product. Pure functions, no I/O: the public API,
 * the dashboard and the tests all feed them plain rows.
 *
 * Times are minutes since midnight in the business's own timezone.
 */

/** Wall clock in the business's timezone (from nowInTimezone()). */
export type Clock = { date: string; minutes: number };

export type Occupancy = { confirmed: number; waitlisted: number; newStudents: number };

const EMPTY: Occupancy = { confirmed: 0, waitlisted: 0, newStudents: 0 };

/** Confirmed / waiting-list / new-student counts per session id. */
export function occupancyBySession(
  bookings: Pick<ClassBooking, 'session_id' | 'status' | 'is_new'>[]
): Map<string, Occupancy> {
  const map = new Map<string, Occupancy>();
  for (const b of bookings) {
    if (b.status === 'cancelled') continue;
    const o = map.get(b.session_id) ?? { ...EMPTY };
    if (b.status === 'confirmed') {
      o.confirmed++;
      if (b.is_new) o.newStudents++;
    } else {
      o.waitlisted++;
    }
    map.set(b.session_id, o);
  }
  return map;
}

export const occupancyOf = (map: Map<string, Occupancy>, sessionId: string): Occupancy =>
  map.get(sessionId) ?? EMPTY;

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000);
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Minutes from the clock until the session starts (negative once it has started). */
export function minutesUntilStart(
  session: Pick<ClassSession, 'date' | 'start_time'>,
  clock: Clock
): number {
  return daysBetween(clock.date, session.date) * 1440 + toMinutes(session.start_time) - clock.minutes;
}

export type SessionState =
  /** A place can be booked right away. */
  | 'open'
  /** Full: the student can join the waiting list. */
  | 'waitlist'
  /** Online booking closed (cut-off reached or the class has started). */
  | 'closed'
  /** Further ahead than students may book. */
  | 'too_early'
  | 'cancelled';

/** What a student can do with a session right now. */
export function sessionState(
  session: Pick<ClassSession, 'date' | 'start_time' | 'capacity' | 'status'>,
  occupancy: Pick<Occupancy, 'confirmed'>,
  clock: Clock,
  settings: Pick<ClassSettings, 'horizonDays' | 'bookingCutoffMinutes'>
): SessionState {
  if (session.status !== 'scheduled') return 'cancelled';
  const until = minutesUntilStart(session, clock);
  if (until <= settings.bookingCutoffMinutes) return 'closed';
  if (daysBetween(clock.date, session.date) > settings.horizonDays) return 'too_early';
  return occupancy.confirmed >= session.capacity ? 'waitlist' : 'open';
}

export const spotsLeft = (
  session: Pick<ClassSession, 'capacity'>,
  occupancy: Pick<Occupancy, 'confirmed'>
): number => Math.max(0, session.capacity - occupancy.confirmed);

/** Can the student still cancel online? Not once the class is this close (or over). */
export function canCancelOnline(
  session: Pick<ClassSession, 'date' | 'start_time'>,
  clock: Clock,
  settings: Pick<ClassSettings, 'cancelCutoffMinutes'>
): boolean {
  return minutesUntilStart(session, clock) > settings.cancelCutoffMinutes;
}

/** Place in the waiting list (1 = next in), or 0 when not on it. */
export function waitlistPosition(
  bookingId: string,
  bookings: Pick<ClassBooking, 'id' | 'status' | 'created_at'>[]
): number {
  const queue = bookings
    .filter((b) => b.status === 'waitlisted')
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1));
  return queue.findIndex((b) => b.id === bookingId) + 1;
}

/** End time ("HH:MM") of a class starting at `start`, or null when it would pass midnight. */
export function classEndTime(start: string, durationMinutes: number): string | null {
  const end = toMinutes(start) + durationMinutes;
  if (!Number.isFinite(end) || end >= 1440) return null;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Students — there are no student accounts: a student is whoever books with
// the same email (or, without one, the same phone number).
// ---------------------------------------------------------------------------

const digits = (phone: string) => phone.replace(/\D/g, '');

/** Identity of the person behind a booking, or null when there is no contact at all. */
export function studentKey(b: Pick<ClassBooking, 'guest_email' | 'guest_phone'>): string | null {
  const email = b.guest_email.trim().toLowerCase();
  if (email) return `e:${email}`;
  const phone = digits(b.guest_phone);
  return phone.length >= 6 ? `p:${phone}` : null;
}

export type Student = {
  key: string;
  name: string;
  email: string;
  phone: string;
  /** Past classes they were confirmed in and did not miss. */
  attended: number;
  noShows: number;
  /** Confirmed places in classes still to come. */
  upcoming: number;
  firstDate: string;
  lastDate: string | null;
  nextDate: string | null;
};

/**
 * Everyone who ever booked, one row per person, from the booking history.
 * Waiting-list and cancelled places do not count as classes. Name, email and
 * phone come from the person's most recent booking.
 */
export function aggregateStudents(
  bookings: Pick<
    ClassBooking,
    'session_id' | 'guest_name' | 'guest_email' | 'guest_phone' | 'status' | 'attendance' | 'created_at'
  >[],
  sessions: Pick<ClassSession, 'id' | 'date' | 'status'>[],
  today: string
): Student[] {
  const sessionById = new Map(sessions.map((s) => [s.id, s]));
  const students = new Map<string, Student & { latest: string }>();

  for (const b of bookings) {
    const key = studentKey(b);
    const session = sessionById.get(b.session_id);
    if (!key || !session) continue;

    let s = students.get(key);
    if (!s) {
      s = {
        key,
        name: b.guest_name,
        email: b.guest_email,
        phone: b.guest_phone,
        attended: 0,
        noShows: 0,
        upcoming: 0,
        firstDate: session.date,
        lastDate: null,
        nextDate: null,
        latest: b.created_at,
      };
      students.set(key, s);
    }
    if (b.created_at >= s.latest) {
      s.latest = b.created_at;
      s.name = b.guest_name;
      s.email = b.guest_email || s.email;
      s.phone = b.guest_phone || s.phone;
    }
    if (session.date < s.firstDate) s.firstDate = session.date;
    if (b.status !== 'confirmed' || session.status !== 'scheduled') continue;

    if (session.date >= today) {
      s.upcoming++;
      if (!s.nextDate || session.date < s.nextDate) s.nextDate = session.date;
    } else if (b.attendance === 'no_show') {
      s.noShows++;
    } else {
      s.attended++;
      if (!s.lastDate || session.date > s.lastDate) s.lastDate = session.date;
    }
  }

  return Array.from(students.values())
    .map(({ latest: _latest, ...student }) => student)
    .sort((a, b) => a.name.localeCompare(b.name));
}
