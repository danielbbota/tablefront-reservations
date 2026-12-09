import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { nowInTimezone } from '../availability';
import { createAdminClient } from '../supabase/admin';
import type { ClassBooking, ClassSession, Restaurant, Staff } from '../types';
import { sendClassPromoted } from './email';
import { addDays } from './logic';

/** How far ahead the dashboard keeps the timetable turned into sessions. */
export const DASHBOARD_HORIZON_DAYS = 60;

/**
 * Make sure the weekly timetable exists as concrete sessions for
 * [from, to]. Idempotent and cheap; a failure is logged, never thrown, so a
 * page still renders the sessions that are already there.
 */
export async function ensureSessions(businessId: string, from: string, to: string): Promise<void> {
  const { error } = await createAdminClient().rpc('ensure_class_sessions', {
    p_restaurant_id: businessId,
    p_from: from,
    p_to: to,
  });
  if (error) console.error('[classes] ensure_class_sessions failed:', error.message);
}

/** Sessions from today on, for everything the studio or its students can see. */
export async function ensureUpcomingSessions(business: Pick<Restaurant, 'id' | 'timezone'>): Promise<void> {
  const today = nowInTimezone(business.timezone).date;
  await ensureSessions(business.id, today, addDays(today, DASHBOARD_HORIZON_DAYS));
}

export async function teacherNames(supabase: SupabaseClient, businessId: string): Promise<Map<string, string>> {
  const { data } = await supabase
    .from('staff')
    .select('id, name')
    .eq('restaurant_id', businessId)
    .returns<Pick<Staff, 'id' | 'name'>[]>();
  return new Map((data ?? []).map((s) => [s.id, s.name]));
}

export async function ownerEmailOf(supabase: SupabaseClient, businessId: string): Promise<string | null> {
  const { data } = await supabase
    .from('owners')
    .select('email')
    .eq('restaurant_id', businessId)
    .limit(1)
    .maybeSingle<{ email: string }>();
  return data?.email ?? null;
}

/**
 * Give free places to the waiting list (oldest first) and email whoever got
 * in. Call it after anything that can free a place: a cancellation, a
 * removed student, a bigger capacity, a reopened class.
 */
export async function fillFromWaitlist(
  business: Restaurant,
  session: ClassSession,
  teacher?: string | null
): Promise<ClassBooking[]> {
  const { data, error } = await createAdminClient()
    .rpc('promote_class_waitlist', { p_restaurant_id: business.id, p_session_id: session.id })
    .returns<ClassBooking[]>();
  if (error) {
    console.error('[classes] promote_class_waitlist failed:', error.message);
    return [];
  }
  const promoted = (data ?? []) as ClassBooking[];
  await Promise.allSettled(
    promoted.filter((b) => b.guest_email).map((b) => sendClassPromoted(business, session, b, teacher))
  );
  return promoted;
}
