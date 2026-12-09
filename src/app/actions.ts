'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendGuestCancellation, sendGuestConfirmation } from '@/lib/email';
import { asLang, getT, type TKey } from '@/lib/i18n';
import type {
  Booking,
  BookingStatus,
  OperatingHours,
  Restaurant,
  ServiceStatus,
} from '@/lib/types';

/**
 * All dashboard reads/writes go through the cookie-based client, so RLS
 * scopes every query to the logged-in owner's restaurant. The service-role
 * client is only used to read the restaurant for the cancellation email.
 *
 * Form-bound actions return void; feedback flows via redirect query params.
 */

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolve the table choice from a booking form. Returns undefined when the
 * form had no floor-table select (free-text table_number is used instead),
 * null for "no table", or {id, name} for an assigned floor table.
 */
async function resolveTableChoice(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  formData: FormData
): Promise<{ id: string; name: string } | null | undefined> {
  const raw = formData.get('tableId');
  if (raw === null) return undefined;
  const id = String(raw);
  if (!UUID_RE.test(id)) return null;
  const { data } = await supabase
    .from('floor_tables')
    .select('id, name')
    .eq('id', id)
    .maybeSingle<{ id: string; name: string }>();
  return data ?? null;
}

export async function login(formData: FormData) {
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
  });
  if (error) fail('/login', 'Invalid email or password');
  redirect('/');
}

export async function logout() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect('/login');
}

export async function setBookingStatus(bookingId: string, status: BookingStatus) {
  const supabase = await createServerSupabase();
  const { data: booking, error } = await supabase
    .from('bookings')
    .update({ status })
    .eq('id', bookingId) // RLS restricts this to the owner's restaurant
    .select()
    .single<Booking>();

  if (error || !booking) fail('/', 'Could not update the booking.');

  if (status === 'cancelled') {
    const { data: restaurant } = await createAdminClient()
      .from('restaurants')
      .select('*')
      .eq('id', booking.restaurant_id)
      .single<Restaurant>();
    if (restaurant) await sendGuestCancellation(restaurant, booking);
  }

  revalidatePath('/');
}

/** Tap-to-toggle service status on the day view (arrived / seated / no-show). */
export async function setServiceStatus(
  bookingId: string,
  status: ServiceStatus,
  date: string
) {
  const supabase = await createServerSupabase();
  const { data: booking } = await supabase
    .from('bookings')
    .select('service_status')
    .eq('id', bookingId)
    .maybeSingle<Pick<Booking, 'service_status'>>();
  if (!booking) fail(`/day?date=${date}`, 'Booking not found.');

  const next = booking.service_status === status ? null : status;
  const { error } = await supabase
    .from('bookings')
    .update({ service_status: next })
    .eq('id', bookingId);
  if (error) fail(`/day?date=${date}`, `Could not update: ${error.message}`);

  revalidatePath('/day');
}

export async function createManualBooking(formData: FormData) {
  const supabase = await createServerSupabase();

  const { data: owner } = await supabase
    .from('owners')
    .select('restaurant_id')
    .single<{ restaurant_id: string }>();
  if (!owner) fail('/bookings/new', 'Not logged in.');

  const partySize = Number(formData.get('partySize'));
  const date = String(formData.get('date') ?? '');
  const time = String(formData.get('time') ?? '');
  const name = String(formData.get('name') ?? '').trim();

  if (!name) fail('/bookings/new', 'Guest name is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('/bookings/new', 'A date is required.');
  if (!/^\d{2}:\d{2}$/.test(time)) fail('/bookings/new', 'A time is required.');
  if (!Number.isInteger(partySize) || partySize < 1)
    fail('/bookings/new', 'Invalid party size.');

  // Guest emails for manual bookings default to the restaurant's language.
  // The full row is needed for the confirmation email below.
  const { data: rest } = await supabase
    .from('restaurants')
    .select('*')
    .single<Restaurant>();

  const tableChoice = await resolveTableChoice(supabase, formData);
  const tableNumber =
    tableChoice === undefined
      ? String(formData.get('table') ?? '').trim() || null
      : tableChoice?.name ?? null;

  // Manual bookings deliberately skip the online capacity cap — the cap only
  // throttles the self-serve widget.
  const { data: created, error } = await supabase
    .from('bookings')
    .insert({
      restaurant_id: owner.restaurant_id,
      guest_lang: rest?.language ?? 'en',
      guest_name: name,
      guest_phone: String(formData.get('phone') ?? '').trim(),
      guest_email: String(formData.get('email') ?? '').trim(),
      party_size: partySize,
      date,
      time_slot: time,
      notes: String(formData.get('notes') ?? '').trim() || null,
      table_number: tableNumber,
      status: 'confirmed',
      source: 'manual',
    })
    .select()
    .single<Booking>();

  if (error || !created)
    fail('/bookings/new', `Could not create the booking: ${error?.message}`);

  if (tableChoice) {
    await supabase.from('booking_tables').insert({
      booking_id: created.id,
      table_id: tableChoice.id,
      restaurant_id: owner.restaurant_id,
    });
  }

  // Same confirmation (with cancel link) the widget sends, when the owner
  // typed a guest email. Swallows its own errors; no owner notice — the
  // owner just made the booking themselves.
  if (created.guest_email && rest) await sendGuestConfirmation(rest, created);

  revalidatePath('/');
  redirect('/');
}

export async function updateBooking(bookingId: string, formData: FormData) {
  const supabase = await createServerSupabase();
  const back = `/bookings/${bookingId}/edit`;

  const partySize = Number(formData.get('partySize'));
  const date = String(formData.get('date') ?? '');
  const time = String(formData.get('time') ?? '');
  const name = String(formData.get('name') ?? '').trim();

  if (!name) fail(back, 'Guest name is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(back, 'A date is required.');
  if (!/^\d{2}:\d{2}$/.test(time)) fail(back, 'A time is required.');
  if (!Number.isInteger(partySize) || partySize < 1) fail(back, 'Invalid party size.');

  const tableChoice = await resolveTableChoice(supabase, formData);
  const tableNumber =
    tableChoice === undefined
      ? String(formData.get('table') ?? '').trim() || null
      : tableChoice?.name ?? null;

  // Owner edits are trusted like manual bookings: no capacity cap check.
  // RLS restricts the update to the owner's own restaurant.
  const { error } = await supabase
    .from('bookings')
    .update({
      guest_name: name,
      guest_phone: String(formData.get('phone') ?? '').trim(),
      guest_email: String(formData.get('email') ?? '').trim(),
      party_size: partySize,
      date,
      time_slot: time,
      notes: String(formData.get('notes') ?? '').trim() || null,
      table_number: tableNumber,
    })
    .eq('id', bookingId);

  if (error) fail(back, `Could not update the booking: ${error.message}`);

  if (tableChoice !== undefined) {
    await supabase.from('booking_tables').delete().eq('booking_id', bookingId);
    if (tableChoice) {
      const { data: owner } = await supabase
        .from('owners')
        .select('restaurant_id')
        .single<{ restaurant_id: string }>();
      if (owner) {
        await supabase.from('booking_tables').insert({
          booking_id: bookingId,
          table_id: tableChoice.id,
          restaurant_id: owner.restaurant_id,
        });
      }
    }
  }

  revalidatePath('/');
  redirect('/');
}

export async function saveSettings(formData: FormData) {
  const supabase = await createServerSupabase();

  const { data: owner } = await supabase
    .from('owners')
    .select('restaurant_id')
    .single<{ restaurant_id: string }>();
  if (!owner) fail('/settings', 'Not logged in.');

  const slotInterval = Number(formData.get('slotInterval'));
  const defaultMaxCovers = Number(formData.get('defaultMaxCovers'));
  const turnTime = Number(formData.get('turnTime') ?? 90);
  if (!Number.isInteger(slotInterval) || slotInterval < 15 || slotInterval > 120)
    fail('/settings', 'Slot interval must be between 15 and 120 minutes.');
  if (!Number.isInteger(defaultMaxCovers) || defaultMaxCovers < 0)
    fail('/settings', 'Default max covers must be 0 or more.');
  if (!Number.isInteger(turnTime) || turnTime < 30 || turnTime > 360)
    fail('/settings', 'Dining time must be between 30 and 360 minutes.');

  const tSet = getT(asLang(String(formData.get('language') ?? 'en')));
  // Empty = the default (one slot before closing).
  const lastRaw = String(formData.get('lastBooking') ?? '').trim();
  const lastBooking = lastRaw === '' ? null : Number(lastRaw);
  if (lastBooking !== null && (!Number.isInteger(lastBooking) || lastBooking < 0 || lastBooking > 360))
    fail('/settings', tSet('settings.err.lastBooking'));

  const timezone = String(formData.get('timezone') ?? '').trim();
  if (timezone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: timezone });
    } catch {
      fail('/settings', `Invalid timezone: ${timezone}`);
    }
  }

  const hours: OperatingHours = {};
  const TIME_RE = /^\d{2}:\d{2}$/;
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  for (let d = 0; d < 7; d++) {
    const open = String(formData.get(`open_${d}`) ?? '18:00');
    const close = String(formData.get(`close_${d}`) ?? '22:00');
    const closed = formData.get(`closed_${d}`) === 'on';
    if (!closed && (!TIME_RE.test(open) || !TIME_RE.test(close) || open >= close))
      fail('/settings', `${DAY_NAMES[d]}: opening time must be before closing time.`);
    hours[String(d)] = { open, close, closed };

    // Optional second service the same day (both empty = one continuous service).
    const open2 = String(formData.get(`open2_${d}`) ?? '').trim();
    const close2 = String(formData.get(`close2_${d}`) ?? '').trim();
    if (open2 || close2) {
      if (!TIME_RE.test(open2) || !TIME_RE.test(close2) || open2 >= close2 || (!closed && open2 < close))
        fail('/settings', tSet('settings.err.secondService', { day: tSet(`days.${d}` as TKey) }));
      hours[String(d)] = { open, close, closed, open2, close2 };
    }
  }

  const language = String(formData.get('language') ?? 'en');
  if (!['en', 'pt', 'de', 'fr'].includes(language)) fail('/settings', 'Invalid language.');

  const { error } = await supabase
    .from('restaurants')
    .update({
      slot_interval_minutes: slotInterval,
      default_max_covers: defaultMaxCovers,
      turn_time_minutes: turnTime,
      operating_hours: hours,
      language,
      // Only written when the form has the field, so a dashboard deployed
      // ahead of migration 0008 keeps saving.
      ...(formData.has('lastBooking') ? { last_booking_minutes: lastBooking } : {}),
      ...(timezone ? { timezone } : {}),
    })
    .eq('id', owner.restaurant_id);
  if (error) fail('/settings', `Could not save settings: ${error.message}`);

  // Per-day cap overrides: blank input = no override (delete the rule).
  for (let d = 0; d < 7; d++) {
    const raw = String(formData.get(`cap_${d}`) ?? '').trim();
    const del = () =>
      supabase
        .from('capacity_rules')
        .delete()
        .eq('restaurant_id', owner.restaurant_id)
        .eq('day_of_week', d)
        .is('specific_date', null)
        .is('time_slot', null);
    if (raw === '') {
      await del();
    } else {
      const cap = Number(raw);
      if (!Number.isInteger(cap) || cap < 0)
        fail('/settings', `Invalid cap override for ${DAY_NAMES[d]}.`);
      await del();
      const { error: capErr } = await supabase.from('capacity_rules').insert({
        restaurant_id: owner.restaurant_id,
        day_of_week: d,
        max_covers: cap,
      });
      if (capErr) fail('/settings', `Could not save cap override: ${capErr.message}`);
    }
  }

  revalidatePath('/settings');
  redirect('/settings?saved=1');
}
