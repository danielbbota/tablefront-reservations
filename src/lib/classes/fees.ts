import type { ClassPayment, ClassPaymentMethod, ClassPlan, ClassStudent } from '../types';

/**
 * Monthly fees: pure rules, no I/O. Back office only — the studio records
 * who owes what and who paid; no money moves through the platform and none
 * of this is ever shown to a student.
 */

export const PAYMENT_METHODS: ClassPaymentMethod[] = ['cash', 'mbway', 'transfer', 'card', 'other'];

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "2026-12-09" → "2026-12-01". */
export const monthStart = (date: string): string => `${date.slice(0, 7)}-01`;

/** "2026-12" (from a URL) → "2026-12-01"; anything else → null. */
export const parseMonth = (raw: string | null | undefined): string | null =>
  raw && MONTH_RE.test(raw) ? `${raw}-01` : null;

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

/** The first day after `month` ("2026-12-01" → "2027-01-01"). */
export const monthEnd = (month: string): string => addMonths(month, 1);

type FeeStudent = Pick<ClassStudent, 'plan_id' | 'fee_cents' | 'member_since' | 'active'>;

/**
 * What the student pays per month: their own amount when one is set,
 * otherwise their plan's price. Null = no monthly fee (drop-in student).
 */
export function feeOf(
  student: Pick<ClassStudent, 'plan_id' | 'fee_cents'>,
  plans: Map<string, Pick<ClassPlan, 'price_cents'>>
): number | null {
  if (student.fee_cents != null) return student.fee_cents;
  const plan = student.plan_id ? plans.get(student.plan_id) : null;
  return plan ? plan.price_cents : null;
}

/** Is a fee expected from this student for this month? */
export function owesFor(student: FeeStudent, fee: number | null, month: string): boolean {
  if (fee == null || fee <= 0 || !student.active || !student.member_since) return false;
  return monthStart(student.member_since) <= month;
}

export type FeeStatus =
  | 'paid'
  /** Expected, and the due day has not passed yet. */
  | 'due'
  | 'overdue'
  /** Nothing expected: no fee, not a member that month, or a month still to come. */
  | 'none';

export function feeStatus(
  student: FeeStudent,
  fee: number | null,
  month: string,
  paid: boolean,
  today: string,
  dueDay: number
): FeeStatus {
  if (paid) return 'paid';
  const current = monthStart(today);
  if (month > current || !owesFor(student, fee, month)) return 'none';
  if (month < current) return 'overdue';
  return Number(today.slice(8, 10)) > dueDay ? 'overdue' : 'due';
}

/**
 * Months the student still owes and that are past their due day, oldest
 * first. Looks back at most `lookback` months so an old, forgotten record
 * does not grow an endless debt.
 */
export function overdueMonths(
  student: FeeStudent,
  fee: number | null,
  paidMonths: Set<string>,
  today: string,
  dueDay: number,
  lookback = 12
): string[] {
  const current = monthStart(today);
  const out: string[] = [];
  for (let i = lookback - 1; i >= 0; i--) {
    const month = addMonths(current, -i);
    if (feeStatus(student, fee, month, paidMonths.has(month), today, dueDay) === 'overdue') out.push(month);
  }
  return out;
}

/** student id → the months they have a payment for. */
export function paidMonthsByStudent(
  payments: Pick<ClassPayment, 'student_id' | 'month'>[]
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const p of payments) {
    const set = map.get(p.student_id) ?? new Set<string>();
    set.add(p.month);
    map.set(p.student_id, set);
  }
  return map;
}

export type MonthTotals = {
  /** Students a fee is expected from this month (paid or not). */
  members: number;
  expectedCents: number;
  receivedCents: number;
  /** Not paid yet, whether or not the due day has passed. */
  outstandingCents: number;
  overdueCents: number;
  paidCount: number;
  overdueCount: number;
};

/** The month's money at a glance. A payment always counts, even from someone who has since left. */
export function monthTotals(
  students: (FeeStudent & Pick<ClassStudent, 'id'>)[],
  plans: Map<string, Pick<ClassPlan, 'price_cents'>>,
  payments: Pick<ClassPayment, 'student_id' | 'month' | 'amount_cents'>[],
  month: string,
  today: string,
  dueDay: number
): MonthTotals {
  const paid = new Map(payments.filter((p) => p.month === month).map((p) => [p.student_id, p.amount_cents]));
  const totals: MonthTotals = {
    members: 0,
    expectedCents: 0,
    receivedCents: 0,
    outstandingCents: 0,
    overdueCents: 0,
    paidCount: 0,
    overdueCount: 0,
  };
  for (const s of students) {
    const fee = feeOf(s, plans);
    const amount = paid.get(s.id);
    if (amount != null) {
      totals.members++;
      totals.paidCount++;
      totals.receivedCents += amount;
      totals.expectedCents += amount;
      continue;
    }
    const status = feeStatus(s, fee, month, false, today, dueDay);
    if (status === 'none') continue;
    totals.members++;
    totals.expectedCents += fee ?? 0;
    totals.outstandingCents += fee ?? 0;
    if (status === 'overdue') {
      totals.overdueCount++;
      totals.overdueCents += fee ?? 0;
    }
  }
  return totals;
}

/**
 * Class occupancy for a set of past sessions: confirmed places over places
 * offered. Cancelled sessions are counted apart and offer no places.
 */
export function occupancySummary(
  sessions: { id: string; capacity: number; status: string }[],
  bookings: { session_id: string; status: string; attendance: string | null; is_new: boolean }[]
) {
  const held = sessions.filter((s) => s.status === 'scheduled');
  const ids = new Set(held.map((s) => s.id));
  const live = bookings.filter((b) => b.status === 'confirmed' && ids.has(b.session_id));
  const places = held.reduce((sum, s) => sum + s.capacity, 0);
  return {
    classes: held.length,
    cancelledClasses: sessions.length - held.length,
    places,
    booked: live.length,
    occupancy: places > 0 ? Math.min(1, live.length / places) : 0,
    attended: live.filter((b) => b.attendance === 'attended').length,
    noShows: live.filter((b) => b.attendance === 'no_show').length,
    newStudents: live.filter((b) => b.is_new).length,
  };
}
