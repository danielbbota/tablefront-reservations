import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addMonths, monthEnd } from './classes/fees';
import type { SummaryRow } from './summary';
import { businessTypeOf, type Appointment, type Booking, type Restaurant, type Staff, type StayReservation, type StayUnit } from './types';

/**
 * Reads one month of reservations for the summary page and its CSV export,
 * under the owner's RLS. `month` is the first day of the month.
 */

type BookingRow = Pick<
  Booking,
  'id' | 'date' | 'time_slot' | 'party_size' | 'status' | 'service_status' | 'source' | 'customer_id' | 'guest_name' | 'guest_phone' | 'guest_email'
>;
type AppointmentRow = Pick<
  Appointment,
  | 'id' | 'date' | 'start_time' | 'status' | 'service_status' | 'source' | 'customer_id'
  | 'guest_name' | 'guest_phone' | 'guest_email' | 'service_id' | 'service_name' | 'staff_id' | 'price_cents'
>;
type StayRow = Pick<
  StayReservation,
  | 'id' | 'unit_id' | 'check_in' | 'check_out' | 'guests' | 'status' | 'stay_status' | 'source' | 'customer_id'
  | 'guest_name' | 'guest_phone' | 'guest_email' | 'total_cents'
>;

const BOOKING = 'id, date, time_slot, party_size, status, service_status, source, customer_id, guest_name, guest_phone, guest_email';
const APPOINTMENT =
  'id, date, start_time, status, service_status, source, customer_id, guest_name, guest_phone, guest_email, service_id, service_name, staff_id, price_cents';
const STAY =
  'id, unit_id, check_in, check_out, guests, status, stay_status, source, customer_id, guest_name, guest_phone, guest_email, total_cents';

const LIMIT = 10000;

export type SummaryData =
  | { kind: 'restaurant'; rows: SummaryRow[]; previous: SummaryRow[]; returning: Set<string>; bookings: BookingRow[] }
  | {
      kind: 'appointments';
      rows: SummaryRow[];
      previous: SummaryRow[];
      returning: Set<string>;
      appointments: AppointmentRow[];
      staff: Pick<Staff, 'id' | 'name'>[];
    }
  | {
      kind: 'stays';
      rows: SummaryRow[];
      previous: SummaryRow[];
      returning: Set<string>;
      /** Every stay with at least one night in the month. */
      stays: StayRow[];
      units: Pick<StayUnit, 'id' | 'name'>[];
    };

const bookingRow = (b: BookingRow): SummaryRow => ({
  date: b.date,
  time: b.time_slot,
  guests: b.party_size,
  status: b.status,
  noShow: b.service_status === 'no_show',
  source: b.source,
  customerId: b.customer_id ?? null,
});

const appointmentRow = (a: AppointmentRow): SummaryRow => ({
  date: a.date,
  time: a.start_time,
  guests: 1,
  status: a.status,
  noShow: a.service_status === 'no_show',
  source: a.source,
  customerId: a.customer_id ?? null,
});

const stayRow = (s: StayRow): SummaryRow => ({
  date: s.check_in,
  time: null,
  guests: s.guests,
  status: s.status,
  noShow: s.stay_status === 'no_show',
  source: s.source,
  customerId: s.customer_id ?? null,
});

/** Customers of the month who already had a confirmed reservation before it. */
async function returningCustomers(supabase: SupabaseClient, rows: SummaryRow[], from: string): Promise<Set<string>> {
  const ids = [...new Set(rows.map((r) => r.customerId).filter((id): id is string => !!id))];
  if (!ids.length) return new Set();
  const { data } = await supabase
    .from('customer_reservations')
    .select('customer_id')
    .in('customer_id', ids)
    .lt('date', from)
    .eq('status', 'confirmed')
    .eq('no_show', false)
    .limit(LIMIT)
    .returns<{ customer_id: string }[]>();
  return new Set((data ?? []).map((r) => r.customer_id));
}

export async function loadSummary(supabase: SupabaseClient, business: Restaurant, month: string): Promise<SummaryData | null> {
  const from = month;
  const to = monthEnd(month);
  const before = addMonths(month, -1);
  const type = businessTypeOf(business);

  if (type === 'restaurant') {
    const [{ data: now }, { data: prev }] = await Promise.all([
      supabase.from('bookings').select(BOOKING).gte('date', from).lt('date', to).order('date').order('time_slot').limit(LIMIT).returns<BookingRow[]>(),
      supabase.from('bookings').select(BOOKING).gte('date', before).lt('date', from).limit(LIMIT).returns<BookingRow[]>(),
    ]);
    const rows = (now ?? []).map(bookingRow);
    return { kind: 'restaurant', rows, previous: (prev ?? []).map(bookingRow), returning: await returningCustomers(supabase, rows, from), bookings: now ?? [] };
  }

  if (type === 'appointments') {
    const [{ data: now }, { data: prev }, { data: staff }] = await Promise.all([
      supabase.from('appointments').select(APPOINTMENT).gte('date', from).lt('date', to).order('date').order('start_time').limit(LIMIT).returns<AppointmentRow[]>(),
      supabase.from('appointments').select(APPOINTMENT).gte('date', before).lt('date', from).limit(LIMIT).returns<AppointmentRow[]>(),
      supabase.from('staff').select('id, name').returns<Pick<Staff, 'id' | 'name'>[]>(),
    ]);
    const rows = (now ?? []).map(appointmentRow);
    return {
      kind: 'appointments',
      rows,
      previous: (prev ?? []).map(appointmentRow),
      returning: await returningCustomers(supabase, rows, from),
      appointments: now ?? [],
      staff: staff ?? [],
    };
  }

  if (type === 'stays') {
    const [{ data: now }, { data: prev }, { data: units }] = await Promise.all([
      supabase.from('stay_reservations').select(STAY).lt('check_in', to).gt('check_out', from).order('check_in').limit(LIMIT).returns<StayRow[]>(),
      supabase.from('stay_reservations').select(STAY).gte('check_in', before).lt('check_in', from).limit(LIMIT).returns<StayRow[]>(),
      supabase.from('stay_units').select('id, name').eq('active', true).order('sort').returns<Pick<StayUnit, 'id' | 'name'>[]>(),
    ]);
    // The month's reservations are the ones that arrive in it.
    const rows = (now ?? []).filter((s) => s.check_in >= from).map(stayRow);
    return {
      kind: 'stays',
      rows,
      previous: (prev ?? []).map(stayRow),
      returning: await returningCustomers(supabase, rows, from),
      stays: now ?? [],
      units: units ?? [],
    };
  }

  return null; // group classes: /classes/summary
}
