import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeSlot, nowInTimezone, toMinutes } from '@/lib/availability';
import { corsJson, corsPreflight } from '@/lib/cors';
import { ensureSessions, teacherNames } from '@/lib/classes/data';
import { addDays, occupancyBySession, occupancyOf, sessionState, spotsLeft } from '@/lib/classes/logic';
import {
  businessTypeOf,
  classSettingsOf,
  type ClassBooking,
  type ClassSession,
  type ClassType,
  type Restaurant,
} from '@/lib/types';

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/public/classes/sessions?restaurant=<id>
 * The timetable a student can book from: every class from now until the
 * business's booking horizon, with whether there is room. Names and contacts
 * of other students never leave the server.
 */
export async function GET(req: NextRequest) {
  const businessId = req.nextUrl.searchParams.get('restaurant');
  if (!businessId) return corsJson({ error: 'restaurant is required' }, 400);

  const supabase = createAdminClient();
  const { data: business } = await supabase
    .from('restaurants')
    .select('*')
    .eq('id', businessId)
    .single<Restaurant>();
  if (!business || businessTypeOf(business) !== 'classes') {
    return corsJson({ error: 'Business not found' }, 404);
  }

  const settings = classSettingsOf(business);
  const clock = nowInTimezone(business.timezone);
  const until = addDays(clock.date, settings.horizonDays);
  await ensureSessions(business.id, clock.date, until);

  const [{ data: sessionRows }, { data: types }, teachers] = await Promise.all([
    supabase
      .from('class_sessions')
      .select('*')
      .eq('restaurant_id', business.id)
      .eq('status', 'scheduled')
      .gte('date', clock.date)
      .lte('date', until)
      .order('date')
      .order('start_time')
      .returns<ClassSession[]>(),
    supabase.from('class_types').select('*').eq('restaurant_id', business.id).returns<ClassType[]>(),
    teacherNames(supabase, business.id),
  ]);
  const typeById = new Map((types ?? []).map((c) => [c.id, c]));
  // A class whose type was switched off is not offered online.
  const sessions = (sessionRows ?? []).filter((s) => {
    const type = s.class_type_id ? typeById.get(s.class_type_id) : null;
    return !type || type.active;
  });

  const ids = sessions.map((s) => s.id);
  const { data: bookings } = ids.length
    ? await supabase
        .from('class_bookings')
        .select('session_id, status, is_new')
        .eq('restaurant_id', business.id)
        .in('session_id', ids)
        .returns<Pick<ClassBooking, 'session_id' | 'status' | 'is_new'>[]>()
    : { data: [] };
  const occupancy = occupancyBySession(bookings ?? []);

  return corsJson({
    business: { id: business.id, name: business.name },
    today: clock.date,
    until,
    showSpots: settings.showSpots,
    sessions: sessions
      .map((s) => {
        const o = occupancyOf(occupancy, s.id);
        const state = sessionState(s, o, clock, settings);
        const type = s.class_type_id ? typeById.get(s.class_type_id) : null;
        return {
          id: s.id,
          date: s.date,
          time: normalizeSlot(s.start_time),
          endTime: normalizeSlot(s.end_time),
          durationMinutes: toMinutes(s.end_time) - toMinutes(s.start_time),
          name: s.class_name,
          color: s.color,
          level: type?.level ?? null,
          description: type?.description ?? null,
          teacher: s.staff_id ? (teachers.get(s.staff_id) ?? null) : null,
          location: s.location,
          note: s.notes,
          state,
          // Exact numbers only when the studio chose to show them.
          spotsLeft: settings.showSpots ? spotsLeft(s, o) : null,
          capacity: settings.showSpots ? s.capacity : null,
        };
      })
      // A class that already started (or closed for booking) is just noise.
      .filter((s) => s.state === 'open' || s.state === 'waitlist'),
  });
}
