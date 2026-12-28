/**
 * The month at a glance for tables, appointments and stays: pure numbers from
 * the month's reservations. No database access here. (Group classes have
 * their own summary in classes/fees.)
 */

/** Any reservation reduced to what the summary needs. */
export type SummaryRow = {
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM[:SS]
  guests: number;
  status: 'confirmed' | 'cancelled' | 'pending_payment';
  noShow: boolean;
  source: string;
  customerId: string | null;
};

export type MonthSummary = {
  /** Confirmed reservations that were not a no-show. */
  reservations: number;
  guests: number;
  noShows: number;
  cancellations: number;
  /** No-shows among the reservations that were expected: 0..1. */
  noShowRate: number;
  /** Distinct customers of the month who had never come before / who had. */
  newCustomers: number;
  returningCustomers: number;
  /** Reservations with no customer record (walk-ins, channel imports). */
  withoutCustomer: number;
  bySource: { key: string; count: number }[];
  /** Monday first; guests per weekday. */
  byWeekday: number[];
  /** Guests per starting hour, only hours that have any. */
  byHour: { hour: number; guests: number }[];
};

const weekdayMondayFirst = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
};

/**
 * `returning` holds the customers who already had a confirmed reservation
 * before this month.
 */
export function summarize(rows: SummaryRow[], returning: ReadonlySet<string>): MonthSummary {
  const out: MonthSummary = {
    reservations: 0,
    guests: 0,
    noShows: 0,
    cancellations: 0,
    noShowRate: 0,
    newCustomers: 0,
    returningCustomers: 0,
    withoutCustomer: 0,
    bySource: [],
    byWeekday: [0, 0, 0, 0, 0, 0, 0],
    byHour: [],
  };
  const sources = new Map<string, number>();
  const hours = new Map<number, number>();
  const customers = new Set<string>();

  for (const r of rows) {
    if (r.status === 'cancelled') {
      out.cancellations++;
      continue;
    }
    if (r.status !== 'confirmed') continue; // held for payment: not a reservation yet
    if (r.noShow) {
      out.noShows++;
      continue;
    }
    out.reservations++;
    out.guests += r.guests;
    sources.set(r.source, (sources.get(r.source) ?? 0) + 1);
    out.byWeekday[weekdayMondayFirst(r.date)] += r.guests;
    if (r.time) {
      const hour = Number(r.time.slice(0, 2));
      hours.set(hour, (hours.get(hour) ?? 0) + r.guests);
    }
    if (r.customerId) customers.add(r.customerId);
    else out.withoutCustomer++;
  }

  for (const id of customers) {
    if (returning.has(id)) out.returningCustomers++;
    else out.newCustomers++;
  }
  const expected = out.reservations + out.noShows;
  out.noShowRate = expected ? out.noShows / expected : 0;
  out.bySource = [...sources].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
  out.byHour = [...hours].map(([hour, guests]) => ({ hour, guests })).sort((a, b) => a.hour - b.hour);
  return out;
}

/** Change against the previous month as a whole percentage; null when there is nothing to compare with. */
export function change(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

export type Ranked = { key: string; label: string; count: number; cents: number };

/**
 * Appointments that happened or will happen (confirmed, not a no-show),
 * grouped by a key (service or professional), most frequent first.
 */
export function rank<T>(
  rows: T[],
  keyOf: (row: T) => string,
  labelOf: (row: T) => string,
  centsOf: (row: T) => number
): Ranked[] {
  const map = new Map<string, Ranked>();
  for (const r of rows) {
    const key = keyOf(r);
    const item = map.get(key) ?? { key, label: labelOf(r), count: 0, cents: 0 };
    item.count++;
    item.cents += centsOf(r);
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const dayNumber = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

/** Nights of the stay [checkIn, checkOut) that fall inside [from, to). */
export function nightsWithin(checkIn: string, checkOut: string, from: string, to: string): number {
  const start = Math.max(dayNumber(checkIn), dayNumber(from));
  const end = Math.min(dayNumber(checkOut), dayNumber(to));
  return Math.max(0, end - start);
}

export type StayRow = {
  unitId: string;
  checkIn: string;
  checkOut: string;
  status: 'confirmed' | 'cancelled' | 'pending_payment';
  noShow: boolean;
  totalCents: number;
};

export type StaysSummary = {
  nights: number;
  available: number;
  /** Nights sold over nights available: 0..1. */
  occupancy: number;
  /** Total of the stays that check in this month. */
  revenueCents: number;
  /** Average length, in nights, of the stays that check in this month. */
  averageNights: number;
  byUnit: { unitId: string; nights: number; occupancy: number }[];
};

/** `from` is the first day of the month, `to` the first day of the next one. */
export function summarizeStays(rows: StayRow[], unitIds: string[], from: string, to: string): StaysSummary {
  const days = dayNumber(to) - dayNumber(from);
  const perUnit = new Map(unitIds.map((id) => [id, 0]));
  let revenueCents = 0;
  let arrivals = 0;
  let arrivalNights = 0;
  for (const r of rows) {
    if (r.status !== 'confirmed' || r.noShow) continue;
    const nights = nightsWithin(r.checkIn, r.checkOut, from, to);
    if (perUnit.has(r.unitId)) perUnit.set(r.unitId, perUnit.get(r.unitId)! + nights);
    if (r.checkIn >= from && r.checkIn < to) {
      revenueCents += r.totalCents;
      arrivals++;
      arrivalNights += dayNumber(r.checkOut) - dayNumber(r.checkIn);
    }
  }
  const nights = [...perUnit.values()].reduce((s, n) => s + n, 0);
  const available = unitIds.length * days;
  return {
    nights,
    available,
    occupancy: available ? Math.min(1, nights / available) : 0,
    revenueCents,
    averageNights: arrivals ? arrivalNights / arrivals : 0,
    byUnit: unitIds.map((unitId) => ({
      unitId,
      nights: perUnit.get(unitId)!,
      occupancy: days ? Math.min(1, perUnit.get(unitId)! / days) : 0,
    })),
  };
}

/** One CSV cell: quoted, and never starting a spreadsheet formula. */
export function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  // A phone number ("+351 912 345 678") starts with + but can run nothing.
  if (/^[=+\-@\t\r]/.test(s) && !/^\+[\d\s().-]+$/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  // BOM so Excel reads accents; CRLF as spreadsheets expect.
  return '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
