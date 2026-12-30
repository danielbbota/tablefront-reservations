import type { CapacityRule, Closure, DayHours, Restaurant, ServiceName } from './types';

/** Minutes since midnight for "HH:MM" or "HH:MM:SS". */
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function toHHMM(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/** Day of week (0 = Sunday) for a YYYY-MM-DD date, timezone-independent. */
export function dayOfWeek(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Current date (YYYY-MM-DD) and time (minutes since midnight) in an IANA timezone. */
export function nowInTimezone(timezone: string): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')),
  };
}

/** Dinner starts here when a day has one continuous service. */
export const DINNER_FROM = '17:00';

const TIME_RE = /^\d{2}:\d{2}/;

/** The day's services as [open, close] minute pairs, in order. */
export function periodsFor(hours: DayHours | undefined): { open: number; close: number }[] {
  if (!hours || hours.closed) return [];
  const periods = [{ open: toMinutes(hours.open), close: toMinutes(hours.close) }];
  if (hours.open2 && hours.close2 && TIME_RE.test(hours.open2) && TIME_RE.test(hours.close2)) {
    periods.push({ open: toMinutes(hours.open2), close: toMinutes(hours.close2) });
  }
  return periods.filter((p) => p.open < p.close).sort((a, b) => a.open - b.open);
}

/**
 * Lunch or dinner for a time on a day. With two services, the second one is
 * dinner; with one continuous service, dinner starts at DINNER_FROM.
 */
export function serviceOf(hours: DayHours | undefined, slot: string): ServiceName {
  const periods = periodsFor(hours);
  const min = toMinutes(slot);
  if (periods.length > 1) return min >= periods[1].open ? 'dinner' : 'lunch';
  return min >= toMinutes(DINNER_FROM) ? 'dinner' : 'lunch';
}

/** Is this service (or the whole day, when `service` is omitted) closed on a date? */
export function isClosed(closures: Closure[], date: string, service?: ServiceName): boolean {
  return closures.some(
    (c) =>
      c.start_date <= date &&
      date <= c.end_date &&
      (c.service === 'all' || (service !== undefined && c.service === service))
  );
}

/**
 * Closures that really close the restaurant. The others (`online_only`) only
 * stop the widget: the day view, the month view and orders must not see them.
 */
export function realClosures(closures: Closure[]): Closure[] {
  return closures.filter((c) => !c.online_only);
}

/**
 * The services of a date that guests could book online (ignoring any online
 * stop), each with whether online booking is stopped for it right now.
 */
export function onlineServices(
  restaurant: Restaurant,
  date: string,
  closures: Closure[]
): { name: ServiceName; stopped: boolean }[] {
  const hours = restaurant.operating_hours[String(dayOfWeek(date))];
  const open = new Set(slotsForDate(restaurant, date, realClosures(closures)).map((time) => serviceOf(hours, time)));
  const stops = closures.filter((c) => c.online_only);
  return (['lunch', 'dinner'] as ServiceName[])
    .filter((name) => open.has(name))
    .map((name) => ({ name, stopped: isClosed(stops, date, name) }));
}

/** Closures that touch a date at all (whole day or one service). */
export function closuresOn(closures: Closure[], date: string): Closure[] {
  return closures.filter((c) => c.start_date <= date && date <= c.end_date);
}

/**
 * All bookable slot times ("HH:MM") for a restaurant on a given date: every
 * service of that weekday, up to the last booking time, minus closures.
 */
export function slotsForDate(restaurant: Restaurant, date: string, closures: Closure[] = []): string[] {
  const hours = restaurant.operating_hours[String(dayOfWeek(date))];
  const interval = restaurant.slot_interval_minutes;
  // Last seating: `last_booking_minutes` before closing, or one slot by default.
  const gap = restaurant.last_booking_minutes ?? interval;
  const slots = new Set<number>();
  for (const { open, close } of periodsFor(hours)) {
    for (let t = open; t + gap <= close; t += interval) slots.add(t);
  }
  return [...slots]
    .sort((a, b) => a - b)
    .map(toHHMM)
    .filter((time) => !isClosed(closures, date, serviceOf(hours, time)));
}

/**
 * Resolve the online cover cap for one slot. Most specific rule wins:
 * date+slot > date > day-of-week+slot > day-of-week > restaurant default.
 */
export function resolveMaxCovers(
  restaurant: Restaurant,
  rules: CapacityRule[],
  date: string,
  slot: string // "HH:MM"
): number {
  const dow = dayOfWeek(date);
  const slotMin = toMinutes(slot);
  const matches = (r: CapacityRule) => {
    if (r.specific_date && r.specific_date !== date) return false;
    if (!r.specific_date && r.day_of_week !== dow) return false;
    if (r.time_slot && toMinutes(r.time_slot) !== slotMin) return false;
    return true;
  };
  const specificity = (r: CapacityRule) =>
    (r.specific_date ? 2 : 0) + (r.time_slot ? 1 : 0);

  const best = rules
    .filter(matches)
    .sort((a, b) => specificity(b) - specificity(a))[0];
  return best ? best.max_covers : restaurant.default_max_covers;
}

export type SlotAvailability = {
  time: string; // "HH:MM"
  remaining: number; // covers still bookable online (0 = full)
};

/**
 * Availability for every slot on a date. `bookedBySlot` maps "HH:MM" →
 * confirmed covers (widget + manual both count against the online cap).
 * Slots already past (restaurant-local time) are excluded for today.
 */
export function availabilityForDate(
  restaurant: Restaurant,
  rules: CapacityRule[],
  date: string,
  bookedBySlot: Map<string, number>,
  closures: Closure[] = []
): SlotAvailability[] {
  const now = nowInTimezone(restaurant.timezone);
  if (date < now.date) return [];

  return slotsForDate(restaurant, date, closures)
    .filter((time) => date !== now.date || toMinutes(time) > now.minutes)
    .map((time) => {
      const cap = resolveMaxCovers(restaurant, rules, date, time);
      const booked = bookedBySlot.get(time) ?? 0;
      return { time, remaining: Math.max(0, cap - booked) };
    });
}

/** Normalize "HH:MM:SS" (Postgres time) to "HH:MM". */
export function normalizeSlot(time: string): string {
  return time.slice(0, 5);
}
