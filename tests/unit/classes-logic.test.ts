// Pure rules of the classes product: when a class can be booked, how many
// places are left, when a student may still cancel, and the student list.
import { describe, expect, it } from 'vitest';
import {
  addDays,
  aggregateStudents,
  canCancelOnline,
  classEndTime,
  daysBetween,
  minutesUntilStart,
  occupancyBySession,
  occupancyOf,
  sessionState,
  spotsLeft,
  studentKey,
  waitlistPosition,
} from '@/lib/classes/logic';

const settings = { horizonDays: 14, bookingCutoffMinutes: 30, cancelCutoffMinutes: 120 };
const session = { date: '2026-10-22', start_time: '18:30:00', capacity: 4, status: 'scheduled' as const };
// Wednesday 2026-10-21, 10:00.
const clock = { date: '2026-10-21', minutes: 600 };

describe('dates', () => {
  it('counts days and adds them across month ends', () => {
    expect(daysBetween('2026-10-21', '2026-10-22')).toBe(1);
    expect(daysBetween('2026-10-21', '2026-10-20')).toBe(-1);
    expect(addDays('2026-10-30', 3)).toBe('2026-11-02');
  });

  it('measures the time until a class starts, negative once started', () => {
    expect(minutesUntilStart(session, clock)).toBe(1440 + 18 * 60 + 30 - 600);
    expect(minutesUntilStart(session, { date: '2026-10-22', minutes: 19 * 60 })).toBe(-30);
  });

  it('computes the end time and refuses classes that run past midnight', () => {
    expect(classEndTime('18:30', 55)).toBe('19:25');
    expect(classEndTime('23:30', 45)).toBeNull();
  });
});

describe('occupancy', () => {
  it('counts confirmed, waiting and new students, ignoring cancelled places', () => {
    const map = occupancyBySession([
      { session_id: 'a', status: 'confirmed', is_new: true },
      { session_id: 'a', status: 'confirmed', is_new: false },
      { session_id: 'a', status: 'waitlisted', is_new: true },
      { session_id: 'a', status: 'cancelled', is_new: true },
      { session_id: 'b', status: 'confirmed', is_new: false },
    ]);
    expect(occupancyOf(map, 'a')).toMatchObject({ confirmed: 2, waitlisted: 1 });
    expect(occupancyOf(map, 'b').confirmed).toBe(1);
    expect(occupancyOf(map, 'missing')).toEqual({ confirmed: 0, waitlisted: 0, newStudents: 0 });
  });

  it('never reports negative places when the studio overbooked by hand', () => {
    expect(spotsLeft({ capacity: 4 }, { confirmed: 1 })).toBe(3);
    expect(spotsLeft({ capacity: 4 }, { confirmed: 6 })).toBe(0);
  });
});

describe('sessionState', () => {
  it('is open while there is room and switches to the waiting list when full', () => {
    expect(sessionState(session, { confirmed: 3 }, clock, settings)).toBe('open');
    expect(sessionState(session, { confirmed: 4 }, clock, settings)).toBe('waitlist');
  });

  it('closes at the booking cut-off and once the class has started', () => {
    const at = (minutes: number) => ({ date: '2026-10-22', minutes });
    expect(sessionState(session, { confirmed: 0 }, at(17 * 60 + 59), settings)).toBe('open');
    expect(sessionState(session, { confirmed: 0 }, at(18 * 60), settings)).toBe('closed');
    expect(sessionState(session, { confirmed: 0 }, at(19 * 60), settings)).toBe('closed');
  });

  it('hides classes beyond the booking horizon and cancelled ones', () => {
    expect(sessionState({ ...session, date: '2026-11-04' }, { confirmed: 0 }, clock, settings)).toBe('open');
    expect(sessionState({ ...session, date: '2026-11-05' }, { confirmed: 0 }, clock, settings)).toBe('too_early');
    expect(sessionState({ ...session, status: 'cancelled' }, { confirmed: 0 }, clock, settings)).toBe('cancelled');
  });
});

describe('canCancelOnline', () => {
  it('allows cancelling until the cut-off, not at or after it', () => {
    const at = (minutes: number) => ({ date: '2026-10-22', minutes });
    expect(canCancelOnline(session, at(16 * 60 + 29), settings)).toBe(true);
    expect(canCancelOnline(session, at(16 * 60 + 30), settings)).toBe(false);
    expect(canCancelOnline(session, at(20 * 60), settings)).toBe(false);
  });
});

describe('waitlistPosition', () => {
  it('orders the queue by arrival and ignores everyone not waiting', () => {
    const bookings = [
      { id: 'c', status: 'waitlisted' as const, created_at: '2026-10-20T10:02:00Z' },
      { id: 'a', status: 'confirmed' as const, created_at: '2026-10-20T09:00:00Z' },
      { id: 'b', status: 'waitlisted' as const, created_at: '2026-10-20T10:01:00Z' },
      { id: 'd', status: 'cancelled' as const, created_at: '2026-10-20T10:00:00Z' },
    ];
    expect(waitlistPosition('b', bookings)).toBe(1);
    expect(waitlistPosition('c', bookings)).toBe(2);
  });
});

describe('students', () => {
  it('identifies a person by email first, then by phone digits', () => {
    expect(studentKey({ guest_email: ' Ada@Example.test ', guest_phone: '' })).toBe('e:ada@example.test');
    expect(studentKey({ guest_email: '', guest_phone: '+351 912 000 111' })).toBe('p:351912000111');
    expect(studentKey({ guest_email: '', guest_phone: '12' })).toBeNull();
  });

  it('builds one row per person from the booking history', () => {
    const sessions = [
      { id: 'past1', date: '2026-10-14', status: 'scheduled' as const },
      { id: 'past2', date: '2026-10-19', status: 'scheduled' as const },
      { id: 'next', date: '2026-10-23', status: 'scheduled' as const },
    ];
    const b = (
      session_id: string,
      guest_email: string,
      status: 'confirmed' | 'waitlisted' | 'cancelled',
      attendance: 'attended' | 'no_show' | null,
      created_at: string,
      guest_name = 'Ada'
    ) => ({ session_id, guest_name, guest_email, guest_phone: '', status, attendance, created_at });
    const students = aggregateStudents(
      [
        b('past1', 'ada@example.test', 'confirmed', 'attended', '2026-10-10T10:00:00Z'),
        b('past2', 'ada@example.test', 'confirmed', 'no_show', '2026-10-15T10:00:00Z'),
        b('next', 'ADA@example.test', 'confirmed', null, '2026-10-20T10:00:00Z', 'Ada Lovelace'),
        b('next', 'bob@example.test', 'waitlisted', null, '2026-10-20T11:00:00Z', 'Bob'),
        b('past1', 'bob@example.test', 'cancelled', null, '2026-10-09T11:00:00Z', 'Bob'),
      ],
      sessions,
      '2026-10-21'
    );
    const ada = students.find((s) => s.key === 'e:ada@example.test')!;
    expect(ada).toMatchObject({
      name: 'Ada Lovelace',
      attended: 1,
      noShows: 1,
      upcoming: 1,
      firstDate: '2026-10-14',
      nextDate: '2026-10-23',
    });
    const bob = students.find((s) => s.key === 'e:bob@example.test')!;
    expect(bob).toMatchObject({ attended: 0, upcoming: 0, nextDate: null });
  });
});
