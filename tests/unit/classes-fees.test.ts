// Monthly fee rules: what a student owes, when it becomes overdue, and the
// month's totals. Pure functions.
import { describe, expect, it } from 'vitest';
import {
  addMonths,
  feeOf,
  feeStatus,
  monthStart,
  monthTotals,
  occupancySummary,
  overdueMonths,
  owesFor,
  paidMonthsByStudent,
  parseMonth,
} from '@/lib/classes/fees';

const plans = new Map([['p45', { price_cents: 4500 }]]);
const member = { id: 's1', plan_id: 'p45', fee_cents: null, member_since: '2026-09-20', active: true };
const DUE = 8;

describe('months', () => {
  it('handles month starts, year ends and URL input', () => {
    expect(monthStart('2026-12-09')).toBe('2026-12-01');
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01');
    expect(parseMonth('2026-12')).toBe('2026-12-01');
    expect(parseMonth('2026-13')).toBeNull();
    expect(parseMonth("2026-12'; drop")).toBeNull();
    expect(parseMonth(undefined)).toBeNull();
  });
});

describe('feeOf', () => {
  it('uses the plan price unless the student has their own amount', () => {
    expect(feeOf(member, plans)).toBe(4500);
    expect(feeOf({ ...member, fee_cents: 3000 }, plans)).toBe(3000);
    expect(feeOf({ ...member, fee_cents: 0 }, plans)).toBe(0);
    expect(feeOf({ plan_id: null, fee_cents: null }, plans)).toBeNull();
    expect(feeOf({ plan_id: 'deleted', fee_cents: null }, plans)).toBeNull();
  });
});

describe('owesFor', () => {
  it('charges from the month the student joined, only while active and with a fee', () => {
    expect(owesFor(member, 4500, '2026-08-01')).toBe(false);
    expect(owesFor(member, 4500, '2026-09-01')).toBe(true);
    expect(owesFor({ ...member, active: false }, 4500, '2026-10-01')).toBe(false);
    expect(owesFor({ ...member, member_since: null }, 4500, '2026-10-01')).toBe(false);
    expect(owesFor(member, null, '2026-10-01')).toBe(false);
    expect(owesFor(member, 0, '2026-10-01')).toBe(false);
  });
});

describe('feeStatus', () => {
  const status = (month: string, paid: boolean, today: string) => feeStatus(member, 4500, month, paid, today, DUE);

  it('is due until the due day and overdue after it', () => {
    expect(status('2026-12-01', false, '2026-12-01')).toBe('due');
    expect(status('2026-12-01', false, '2026-12-08')).toBe('due');
    expect(status('2026-12-01', false, '2026-12-09')).toBe('overdue');
  });

  it('keeps an unpaid earlier month overdue and expects nothing for months to come', () => {
    expect(status('2026-11-01', false, '2026-12-02')).toBe('overdue');
    expect(status('2027-01-01', false, '2026-12-20')).toBe('none');
    expect(status('2026-08-01', false, '2026-12-20')).toBe('none');
  });

  it('is paid whenever there is a payment, even for someone who left', () => {
    expect(status('2026-11-01', true, '2026-12-20')).toBe('paid');
    expect(feeStatus({ ...member, active: false }, 4500, '2026-11-01', true, '2026-12-20', DUE)).toBe('paid');
  });
});

describe('overdueMonths', () => {
  it('lists unpaid months past their due day, oldest first', () => {
    const paid = new Set(['2026-09-01', '2026-11-01']);
    expect(overdueMonths(member, 4500, paid, '2026-12-09', DUE)).toEqual(['2026-10-01', '2026-12-01']);
    expect(overdueMonths(member, 4500, paid, '2026-12-05', DUE)).toEqual(['2026-10-01']);
  });

  it('looks back a limited number of months', () => {
    const old = { ...member, member_since: '2020-01-01' };
    expect(overdueMonths(old, 4500, new Set(), '2026-12-20', DUE, 3)).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
  });

  it('is empty for students without a fee', () => {
    expect(overdueMonths({ ...member, plan_id: null }, null, new Set(), '2026-12-20', DUE)).toEqual([]);
  });
});

describe('monthTotals', () => {
  it('adds up what was received, what is still to come and what is late', () => {
    const students = [
      member,
      { ...member, id: 's2', fee_cents: 3000 },
      { ...member, id: 's3' },
      { ...member, id: 's4', plan_id: null },
      { ...member, id: 's5', active: false },
      { ...member, id: 's6', member_since: '2027-01-05' },
    ];
    const payments = [
      { student_id: 's1', month: '2026-12-01', amount_cents: 4500 },
      { student_id: 's5', month: '2026-12-01', amount_cents: 4000 },
      { student_id: 's2', month: '2026-11-01', amount_cents: 3000 },
    ];
    expect(monthTotals(students, plans, payments, '2026-12-01', '2026-12-09', DUE)).toEqual({
      members: 4,
      expectedCents: 4500 + 4000 + 3000 + 4500,
      receivedCents: 8500,
      outstandingCents: 7500,
      overdueCents: 7500,
      paidCount: 2,
      overdueCount: 2,
    });
    const early = monthTotals(students, plans, payments, '2026-12-01', '2026-12-03', DUE);
    expect(early.outstandingCents).toBe(7500);
    expect(early.overdueCount).toBe(0);
  });

  it('groups payments by student', () => {
    const map = paidMonthsByStudent([
      { student_id: 'a', month: '2026-11-01' },
      { student_id: 'a', month: '2026-12-01' },
      { student_id: 'b', month: '2026-12-01' },
    ]);
    expect([...map.get('a')!]).toEqual(['2026-11-01', '2026-12-01']);
    expect(map.get('c')).toBeUndefined();
  });
});

describe('occupancySummary', () => {
  it('measures confirmed places against places offered, leaving cancelled classes out', () => {
    const sessions = [
      { id: 'a', capacity: 4, status: 'scheduled' },
      { id: 'b', capacity: 6, status: 'scheduled' },
      { id: 'c', capacity: 10, status: 'cancelled' },
    ];
    const b = (session_id: string, status: string, attendance: string | null = null, is_new = false) => ({
      session_id, status, attendance, is_new,
    });
    expect(
      occupancySummary(sessions, [
        b('a', 'confirmed', 'attended', true),
        b('a', 'confirmed', 'no_show'),
        b('a', 'waitlisted'),
        b('b', 'confirmed', 'attended'),
        b('b', 'cancelled'),
        b('c', 'confirmed'),
      ])
    ).toEqual({ classes: 2, cancelledClasses: 1, places: 10, booked: 3, occupancy: 0.3, attended: 2, noShows: 1, newStudents: 1 });
    expect(occupancySummary([], []).occupancy).toBe(0);
  });
});
