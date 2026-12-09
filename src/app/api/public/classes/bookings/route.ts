import { NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { UUID_RE } from '@/lib/appointments/data';
import { corsJson, corsPreflight } from '@/lib/cors';
import { ownerEmailOf, teacherNames } from '@/lib/classes/data';
import {
  sendClassConfirmation,
  sendClassNewStudentNotice,
  sendClassWaitlisted,
} from '@/lib/classes/email';
import { sessionState, waitlistPosition } from '@/lib/classes/logic';
import { asLang } from '@/lib/i18n';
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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * POST /api/public/classes/bookings
 * Body: { restaurant, session, name, phone, email, notes?, lang?, waitlist? }
 *
 * Books one place for one person, atomically: a class can never go over its
 * capacity. When it is full the student joins the waiting list (unless
 * `waitlist` is false, then the answer is 409 CLASS_FULL). The studio is
 * emailed only when the student is new.
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return corsJson({ error: 'Invalid JSON body' }, 400);
  }
  if (!body || typeof body !== 'object') return corsJson({ error: 'Invalid JSON body' }, 400);

  const businessId = String(body.restaurant ?? '');
  const sessionId = String(body.session ?? '');
  const name = String(body.name ?? '').trim();
  const phone = String(body.phone ?? '').trim();
  const email = String(body.email ?? '').trim();
  const notes = String(body.notes ?? '').trim().slice(0, 1000) || null;
  const lang = ['en', 'pt', 'de', 'fr'].includes(String(body.lang)) ? String(body.lang) : null;
  const allowWaitlist = body.waitlist !== false;

  if (!businessId) return corsJson({ error: 'Missing restaurant' }, 400);
  if (!UUID_RE.test(sessionId)) return corsJson({ error: 'Invalid class' }, 400);
  if (!name || name.length > 120) return corsJson({ error: 'Name is required' }, 400);
  if (!phone || phone.length > 40) return corsJson({ error: 'Phone is required' }, 400);
  if (!EMAIL_RE.test(email) || email.length > 200)
    return corsJson({ error: 'A valid email is required' }, 400);

  const supabase = createAdminClient();
  const { data: business } = await supabase
    .from('restaurants')
    .select('*')
    .eq('id', businessId)
    .single<Restaurant>();
  if (!business || businessTypeOf(business) !== 'classes') {
    return corsJson({ error: 'Business not found' }, 404);
  }

  const { data: session } = await supabase
    .from('class_sessions')
    .select('*')
    .eq('id', sessionId)
    .eq('restaurant_id', business.id)
    .maybeSingle<ClassSession>();
  if (!session) return corsJson({ error: 'Class not found' }, 404);

  if (session.class_type_id) {
    const { data: type } = await supabase
      .from('class_types')
      .select('active')
      .eq('id', session.class_type_id)
      .maybeSingle<Pick<ClassType, 'active'>>();
    if (type && !type.active) return corsJson({ error: 'Class not found' }, 404);
  }

  // Bookable window, in the business's own timezone. Capacity itself is
  // decided by the database function below, not here.
  const clock = nowInTimezone(business.timezone);
  const window = sessionState(session, { confirmed: 0 }, clock, classSettingsOf(business));
  if (window === 'cancelled') {
    return corsJson({ error: 'This class was cancelled.', code: 'SESSION_CANCELLED' }, 409);
  }
  if (window !== 'open') {
    return corsJson({ error: 'Booking for this class is closed.', code: 'BOOKING_CLOSED' }, 409);
  }

  const { data: booking, error } = await supabase
    .rpc('book_class', {
      p_restaurant_id: business.id,
      p_session_id: session.id,
      p_guest_name: name,
      p_guest_phone: phone,
      p_guest_email: email,
      p_notes: notes,
      p_source: 'widget',
      p_guest_lang: asLang(lang ?? business.language),
      p_allow_waitlist: allowWaitlist,
      p_force: false,
      p_today: clock.date,
    })
    .single<ClassBooking>();

  if (error || !booking) {
    const message = error?.message ?? '';
    if (message.includes('CLASS_FULL')) {
      return corsJson({ error: 'This class is full.', code: 'CLASS_FULL' }, 409);
    }
    if (message.includes('ALREADY_BOOKED')) {
      return corsJson({ error: 'You already have a place in this class.', code: 'ALREADY_BOOKED' }, 409);
    }
    if (message.includes('SESSION_CANCELLED')) {
      return corsJson({ error: 'This class was cancelled.', code: 'SESSION_CANCELLED' }, 409);
    }
    console.error('[classes] booking failed:', error);
    return corsJson({ error: 'Could not book the class. Please try again.' }, 500);
  }

  let position = 0;
  if (booking.status === 'waitlisted') {
    const { data: queue } = await supabase
      .from('class_bookings')
      .select('id, status, created_at')
      .eq('session_id', session.id)
      .eq('status', 'waitlisted')
      .returns<Pick<ClassBooking, 'id' | 'status' | 'created_at'>[]>();
    position = waitlistPosition(booking.id, queue ?? []);
  }

  const teacher = session.staff_id
    ? ((await teacherNames(supabase, business.id)).get(session.staff_id) ?? null)
    : null;

  // The studio hears about a booking only when the student is new, and only
  // once: not again for every further class they book before the first one.
  let notifyOwner: string | null = null;
  if (booking.is_new) {
    const { data: earlier } = await supabase
      .from('class_bookings')
      .select('id')
      .eq('restaurant_id', business.id)
      .ilike('guest_email', email)
      .neq('id', booking.id)
      .limit(1)
      .returns<{ id: string }[]>();
    if (!earlier?.length) notifyOwner = await ownerEmailOf(supabase, business.id);
  }

  // Notifications swallow their own errors; awaited because serverless kills
  // un-awaited promises once the response is returned.
  await Promise.allSettled([
    booking.status === 'waitlisted'
      ? sendClassWaitlisted(business, session, booking, position, teacher)
      : sendClassConfirmation(business, session, booking, teacher),
    notifyOwner
      ? sendClassNewStudentNotice(business, session, booking, notifyOwner, teacher)
      : Promise.resolve(),
  ]);

  return corsJson(
    {
      booking: {
        id: booking.id,
        status: booking.status,
        waitlistPosition: position || null,
        className: session.class_name,
        date: session.date,
        time: normalizeSlot(session.start_time),
        endTime: normalizeSlot(session.end_time),
        teacher,
        location: session.location,
      },
    },
    201
  );
}
