'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { normalizeSlot, toHHMM, toMinutes } from '@/lib/availability';
import { asLang, getT } from '@/lib/i18n';
import type { Booking, Restaurant, ServiceName } from '@/lib/types';

/**
 * Service tools for the restaurant dashboard: one-tap edits on the day view
 * and closed dates. Everything goes through the cookie-based client, so RLS
 * scopes each query to the logged-in owner's restaurant.
 */

/**
 * One tap on the day view: one guest more or fewer, or one slot earlier or
 * later. Like every owner edit, it is not checked against the online cap.
 */
export async function adjustBooking(bookingId: string, field: 'party' | 'time', delta: 1 | -1): Promise<void> {
  if (delta !== 1 && delta !== -1) return;
  const supabase = await createServerSupabase();
  const [{ data: booking }, { data: restaurant }] = await Promise.all([
    supabase
      .from('bookings')
      .select('id, party_size, time_slot')
      .eq('id', bookingId)
      .maybeSingle<Pick<Booking, 'id' | 'party_size' | 'time_slot'>>(),
    supabase.from('restaurants').select('*').single<Restaurant>(),
  ]);
  if (!booking || !restaurant) return;

  if (field === 'party') {
    const next = booking.party_size + delta;
    if (next < 1 || next > 50) return;
    await supabase.from('bookings').update({ party_size: next }).eq('id', bookingId);
  } else {
    const next = toMinutes(normalizeSlot(booking.time_slot)) + delta * restaurant.slot_interval_minutes;
    if (next < 0 || next > 23 * 60 + 59) return;
    await supabase.from('bookings').update({ time_slot: toHHMM(next) }).eq('id', bookingId);
  }
  revalidatePath('/day');
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function addClosure(formData: FormData) {
  const supabase = await createServerSupabase();
  const { data: restaurant } = await supabase.from('restaurants').select('*').single<Restaurant>();
  if (!restaurant) redirect('/login');
  const t = getT(asLang(restaurant.language));
  const fail = (message: string): never => redirect(`/settings?error=${encodeURIComponent(message)}#closures`);

  const start = String(formData.get('start') ?? '');
  const end = String(formData.get('end') ?? '') || start;
  const service = String(formData.get('service') ?? 'all');
  const note = String(formData.get('note') ?? '').trim().slice(0, 120) || null;
  if (!DATE_RE.test(start) || !DATE_RE.test(end) || end < start) fail(t('closures.err.dates'));
  if (!['all', 'lunch', 'dinner'].includes(service)) fail(t('closures.err.save'));

  const { error } = await supabase
    .from('closures')
    .insert({ restaurant_id: restaurant.id, start_date: start, end_date: end, service, note });
  if (error) fail(t('closures.err.save'));

  revalidatePath('/settings');
  redirect('/settings?saved=1#closures');
}

export async function deleteClosure(closureId: string) {
  const supabase = await createServerSupabase();
  await supabase.from('closures').delete().eq('id', closureId); // RLS: own restaurant only
  revalidatePath('/settings');
  redirect('/settings?saved=1#closures');
}

/**
 * Day view: stop (or reopen) online booking for lunch or dinner of one date,
 * for example when the service is full. The team can still book by hand.
 */
export async function setOnlineBookings(date: string, service: ServiceName, open: boolean): Promise<void> {
  if (!DATE_RE.test(date) || (service !== 'lunch' && service !== 'dinner')) return;
  const supabase = await createServerSupabase();
  const { data: restaurant } = await supabase.from('restaurants').select('*').single<Restaurant>();
  if (!restaurant) redirect('/login');

  // Reopening removes every stop for that service; stopping starts clean too,
  // so two taps never leave two rows. RLS: own restaurant only.
  await supabase
    .from('closures')
    .delete()
    .eq('online_only', true)
    .eq('start_date', date)
    .eq('end_date', date)
    .eq('service', service);
  if (!open) {
    const { error } = await supabase
      .from('closures')
      .insert({ restaurant_id: restaurant.id, start_date: date, end_date: date, service, online_only: true });
    if (error) {
      const t = getT(asLang(restaurant.language));
      redirect(`/day?date=${date}&error=${encodeURIComponent(t('online.err'))}`);
    }
  }
  revalidatePath('/day');
}
