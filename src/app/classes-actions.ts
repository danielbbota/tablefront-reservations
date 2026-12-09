'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServerSupabase } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { nowInTimezone, normalizeSlot, toMinutes } from '@/lib/availability';
import { isRealDate, UUID_RE } from '@/lib/appointments/data';
import { ensureUpcomingSessions, fillFromWaitlist } from '@/lib/classes/data';
import {
  sendClassCancellation,
  sendClassConfirmation,
  sendClassPromoted,
  sendClassSessionCancelled,
  sendClassWaitlisted,
} from '@/lib/classes/email';
import { classEndTime, waitlistPosition } from '@/lib/classes/logic';
import { asLang, getT } from '@/lib/i18n';
import type {
  ClassAttendance,
  ClassBooking,
  ClassSchedule,
  ClassSession,
  ClassType,
  Restaurant,
  Staff,
} from '@/lib/types';

/**
 * Dashboard actions for the group-classes product. Reads and plain writes go
 * through the owner's cookie client, so RLS scopes them to the owner's own
 * business. Booking a place and filling the waiting list go through the
 * service-role functions of migration 0007, after the session was read under
 * RLS, which proves it is the owner's.
 *
 * Form-bound actions return void; feedback flows via redirect query params.
 */

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const LIVE = ['confirmed', 'waitlisted'];

function fail(path: string, message: string): never {
  redirect(`${path}${path.includes('?') ? '&' : '?'}error=${encodeURIComponent(message)}`);
}

async function context() {
  const supabase = await createServerSupabase();
  const { data: business } = await supabase.from('restaurants').select('*').single<Restaurant>();
  if (!business) redirect('/login');
  return {
    supabase,
    business,
    t: getT(asLang(business.language)),
    today: nowInTimezone(business.timezone).date,
  };
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? '').trim();

/** "" -> null; a whole number in [min, max] -> the number; anything else -> NaN. */
function optionalInt(raw: string, min: number, max: number): number | null {
  if (raw === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
}

async function teacherName(supabase: SupabaseClient, staffId: string | null): Promise<string | null> {
  if (!staffId) return null;
  const { data } = await supabase.from('staff').select('name').eq('id', staffId).maybeSingle<Pick<Staff, 'name'>>();
  return data?.name ?? null;
}

/** The owner's own teacher, or null for "no teacher". Fails on an id that is not theirs. */
async function readTeacher(
  supabase: SupabaseClient,
  raw: string,
  back: string,
  message: string
): Promise<string | null> {
  if (!raw) return null;
  if (!UUID_RE.test(raw)) fail(back, message);
  const { data } = await supabase.from('staff').select('id').eq('id', raw).maybeSingle<{ id: string }>();
  if (!data) fail(back, message);
  return data.id;
}

/** Future sessions (from today) matching a filter, that nobody holds a place in. */
async function emptyFutureSessions(
  supabase: SupabaseClient,
  column: 'schedule_id' | 'class_type_id',
  id: string,
  today: string
): Promise<string[]> {
  const { data: sessions } = await supabase
    .from('class_sessions')
    .select('id')
    .eq(column, id)
    .gte('date', today)
    .returns<{ id: string }[]>();
  const ids = (sessions ?? []).map((s) => s.id);
  if (!ids.length) return [];
  const { data: held } = await supabase
    .from('class_bookings')
    .select('session_id')
    .in('session_id', ids)
    .in('status', LIVE)
    .returns<{ session_id: string }[]>();
  const busy = new Set((held ?? []).map((b) => b.session_id));
  return ids.filter((sessionId) => !busy.has(sessionId));
}

function revalidate() {
  revalidatePath('/classes');
  revalidatePath('/classes/setup');
}

// ---------------------------------------------------------------------------
// Class types
// ---------------------------------------------------------------------------

export async function saveClassType(formData: FormData) {
  const { supabase, business, t, today } = await context();
  const id = text(formData, 'id');
  const editing = UUID_RE.test(id);
  const back = editing ? `/classes/setup?edit=${id}` : '/classes/setup';

  const name = text(formData, 'name');
  const duration = Number(formData.get('duration'));
  const capacity = Number(formData.get('capacity'));
  const color = text(formData, 'color') || '#c9954a';

  if (!name || name.length > 120) fail(back, t('cls.err.name'));
  if (!Number.isInteger(duration) || duration < 5 || duration > 480) fail(back, t('cls.err.duration'));
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500) fail(back, t('cls.err.capacity'));
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) fail(back, t('cls.err.color'));

  const row = {
    name,
    description: text(formData, 'description') || null,
    level: text(formData, 'level') || null,
    duration_minutes: duration,
    capacity,
    color,
    active: editing ? formData.get('active') === 'on' : true,
  };

  if (!editing) {
    const { error } = await supabase.from('class_types').insert({ ...row, restaurant_id: business.id });
    if (error) fail(back, t('cls.err.save', { message: error.message }));
    revalidate();
    redirect('/classes/setup?saved=1');
  }

  const { data: before } = await supabase.from('class_types').select('*').eq('id', id).maybeSingle<ClassType>();
  if (!before) fail('/classes/setup', t('cls.err.notFound'));
  const { error } = await supabase.from('class_types').update(row).eq('id', id);
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  // Carry what changed over to the classes still to come. Only the fields the
  // owner just changed are touched, so a one-off edit of a single class (a
  // substitute teacher, a bigger room) survives.
  const { data: future } = await supabase
    .from('class_sessions')
    .select('*')
    .eq('class_type_id', id)
    .eq('status', 'scheduled')
    .gte('date', today)
    .returns<ClassSession[]>();
  const grown: ClassSession[] = [];
  for (const session of future ?? []) {
    const patch: Partial<ClassSession> = {};
    if (before.name !== name) patch.class_name = name;
    if (before.color !== color) patch.color = color;
    if (before.duration_minutes !== duration) {
      const end = classEndTime(normalizeSlot(session.start_time), duration);
      if (end) patch.end_time = end;
    }
    if (before.capacity !== capacity && session.capacity === before.capacity) patch.capacity = capacity;
    if (!Object.keys(patch).length) continue;
    await supabase.from('class_sessions').update(patch).eq('id', session.id);
    if (patch.capacity && patch.capacity > session.capacity) grown.push({ ...session, ...patch });
  }
  for (const session of grown) {
    await fillFromWaitlist(business, session, await teacherName(supabase, session.staff_id));
  }

  if (row.active && !before.active) await ensureUpcomingSessions(business);
  revalidate();
  redirect('/classes/setup?saved=1');
}

/**
 * Delete a class type: its weekly slots go with it and future classes nobody
 * booked are removed. Classes with students stay (under their own name) until
 * the owner cancels them, so nobody loses a place silently.
 */
export async function deleteClassType(typeId: string) {
  const { supabase, t, today } = await context();
  const empty = await emptyFutureSessions(supabase, 'class_type_id', typeId, today);
  if (empty.length) await supabase.from('class_sessions').delete().in('id', empty);
  const { error } = await supabase.from('class_types').delete().eq('id', typeId);
  if (error) fail('/classes/setup', t('cls.err.save', { message: error.message }));
  revalidate();
  redirect('/classes/setup?deleted=1');
}

// ---------------------------------------------------------------------------
// Weekly timetable
// ---------------------------------------------------------------------------

/** Add one weekly slot per ticked weekday. */
export async function addSchedule(formData: FormData) {
  const { supabase, business, t, today } = await context();
  const back = '/classes/setup';

  const typeId = text(formData, 'typeId');
  const time = text(formData, 'time');
  const days = Array.from(new Set(formData.getAll('days').map(Number))).filter(
    (d) => Number.isInteger(d) && d >= 0 && d <= 6
  );
  const capacity = optionalInt(text(formData, 'capacity'), 1, 500);
  const startDate = text(formData, 'startDate') || today;
  const endDate = text(formData, 'endDate') || null;

  if (!UUID_RE.test(typeId)) fail(back, t('cls.err.type'));
  if (!days.length) fail(back, t('cls.err.day'));
  if (!TIME_RE.test(time)) fail(back, t('cls.err.time'));
  if (Number.isNaN(capacity)) fail(back, t('cls.err.capacity'));
  if (!isRealDate(startDate) || (endDate !== null && !isRealDate(endDate))) fail(back, t('cls.err.date'));
  if (endDate !== null && endDate < startDate) fail(back, t('cls.err.dates'));

  const { data: type } = await supabase.from('class_types').select('*').eq('id', typeId).maybeSingle<ClassType>();
  if (!type) fail(back, t('cls.err.type'));
  if (!classEndTime(time, type.duration_minutes)) fail(back, t('cls.err.pastMidnight'));
  const staffId = await readTeacher(supabase, text(formData, 'staffId'), back, t('appt.err.staff'));

  const { error } = await supabase.from('class_schedules').insert(
    days.map((day) => ({
      restaurant_id: business.id,
      class_type_id: type.id,
      staff_id: staffId,
      day_of_week: day,
      start_time: time,
      capacity,
      location: text(formData, 'location') || null,
      start_date: startDate,
      end_date: endDate,
    }))
  );
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  await ensureUpcomingSessions(business);
  revalidate();
  redirect('/classes/setup?saved=1');
}

/**
 * Change a weekly slot's teacher, capacity, room or end date. The day and the
 * time are fixed (remove the slot and add another to move a class). Future
 * classes still carrying the old value follow; ones edited by hand keep theirs.
 */
export async function updateSchedule(scheduleId: string, formData: FormData) {
  const { supabase, business, t, today } = await context();
  const back = `/classes/setup?slot=${scheduleId}`;

  const { data: before } = await supabase
    .from('class_schedules')
    .select('*')
    .eq('id', scheduleId)
    .maybeSingle<ClassSchedule>();
  if (!before) fail('/classes/setup', t('cls.err.notFound'));
  const { data: type } = await supabase
    .from('class_types')
    .select('*')
    .eq('id', before.class_type_id)
    .maybeSingle<ClassType>();
  if (!type) fail('/classes/setup', t('cls.err.notFound'));

  const capacity = optionalInt(text(formData, 'capacity'), 1, 500);
  const endDate = text(formData, 'endDate') || null;
  const location = text(formData, 'location') || null;
  if (Number.isNaN(capacity)) fail(back, t('cls.err.capacity'));
  if (endDate !== null && !isRealDate(endDate)) fail(back, t('cls.err.date'));
  if (endDate !== null && endDate < before.start_date) fail(back, t('cls.err.dates'));
  const staffId = await readTeacher(supabase, text(formData, 'staffId'), back, t('appt.err.staff'));

  const { error } = await supabase
    .from('class_schedules')
    .update({ staff_id: staffId, capacity, location, end_date: endDate })
    .eq('id', scheduleId);
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  const oldCapacity = before.capacity ?? type.capacity;
  const newCapacity = capacity ?? type.capacity;
  const { data: future } = await supabase
    .from('class_sessions')
    .select('*')
    .eq('schedule_id', scheduleId)
    .eq('status', 'scheduled')
    .gte('date', today)
    .returns<ClassSession[]>();
  const teacher = await teacherName(supabase, staffId);
  for (const session of future ?? []) {
    const patch: Partial<ClassSession> = {};
    if (before.staff_id !== staffId && session.staff_id === before.staff_id) patch.staff_id = staffId;
    if (oldCapacity !== newCapacity && session.capacity === oldCapacity) patch.capacity = newCapacity;
    if (before.location !== location && session.location === before.location) patch.location = location;
    if (!Object.keys(patch).length) continue;
    await supabase.from('class_sessions').update(patch).eq('id', session.id);
    if (patch.capacity && patch.capacity > session.capacity) {
      await fillFromWaitlist(business, { ...session, ...patch }, teacher);
    }
  }
  // Past the new end date: drop the classes nobody is in.
  if (endDate) {
    const empty = await emptyFutureSessions(supabase, 'schedule_id', scheduleId, today);
    const late = (future ?? []).filter((s) => s.date > endDate && empty.includes(s.id)).map((s) => s.id);
    if (late.length) await supabase.from('class_sessions').delete().in('id', late);
  }

  await ensureUpcomingSessions(business);
  revalidate();
  redirect('/classes/setup?saved=1');
}

/** Remove a weekly slot. Future classes with students stay until cancelled. */
export async function deleteSchedule(scheduleId: string) {
  const { supabase, t, today } = await context();
  const empty = await emptyFutureSessions(supabase, 'schedule_id', scheduleId, today);
  if (empty.length) await supabase.from('class_sessions').delete().in('id', empty);
  const { error } = await supabase.from('class_schedules').delete().eq('id', scheduleId);
  if (error) fail('/classes/setup', t('cls.err.save', { message: error.message }));
  revalidate();
  redirect('/classes/setup?removed=1');
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export async function addOneOffSession(formData: FormData) {
  const { supabase, business, t } = await context();
  const back = '/classes/setup';

  const typeId = text(formData, 'typeId');
  const date = text(formData, 'date');
  const time = text(formData, 'time');
  const capacity = optionalInt(text(formData, 'capacity'), 1, 500);

  if (!UUID_RE.test(typeId)) fail(back, t('cls.err.type'));
  if (!isRealDate(date)) fail(back, t('cls.err.date'));
  if (!TIME_RE.test(time)) fail(back, t('cls.err.time'));
  if (Number.isNaN(capacity)) fail(back, t('cls.err.capacity'));

  const { data: type } = await supabase.from('class_types').select('*').eq('id', typeId).maybeSingle<ClassType>();
  if (!type) fail(back, t('cls.err.type'));
  const end = classEndTime(time, type.duration_minutes);
  if (!end) fail(back, t('cls.err.pastMidnight'));
  const staffId = await readTeacher(supabase, text(formData, 'staffId'), back, t('appt.err.staff'));

  const { data: created, error } = await supabase
    .from('class_sessions')
    .insert({
      restaurant_id: business.id,
      class_type_id: type.id,
      staff_id: staffId,
      date,
      start_time: time,
      end_time: end,
      capacity: capacity ?? type.capacity,
      class_name: type.name,
      color: type.color,
      location: text(formData, 'location') || null,
    })
    .select('id')
    .single<{ id: string }>();
  if (error || !created) fail(back, t('cls.err.save', { message: error?.message ?? '' }));

  revalidate();
  redirect(`/classes/${created.id}`);
}

async function readSession(supabase: SupabaseClient, sessionId: string) {
  const { data } = await supabase.from('class_sessions').select('*').eq('id', sessionId).maybeSingle<ClassSession>();
  return data;
}

async function liveBookings(supabase: SupabaseClient, sessionId: string): Promise<ClassBooking[]> {
  const { data } = await supabase
    .from('class_bookings')
    .select('*')
    .eq('session_id', sessionId)
    .in('status', LIVE)
    .returns<ClassBooking[]>();
  return data ?? [];
}

/** Teacher, capacity, room and note of one class; its time only while nobody is booked. */
export async function updateSession(sessionId: string, formData: FormData) {
  const { supabase, business, t } = await context();
  const back = `/classes/${sessionId}`;
  const session = await readSession(supabase, sessionId);
  if (!session) fail('/classes', t('cls.err.notFound'));

  const capacity = Number(formData.get('capacity'));
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 500) fail(back, t('cls.err.capacity'));
  const staffId = await readTeacher(supabase, text(formData, 'staffId'), back, t('appt.err.staff'));

  const patch: Partial<ClassSession> = {
    staff_id: staffId,
    capacity,
    location: text(formData, 'location') || null,
    notes: text(formData, 'notes').slice(0, 500) || null,
  };

  // Moving a class people already booked would need telling every one of
  // them; the form locks the time then, and so does the server.
  const time = text(formData, 'time');
  if (time && time !== normalizeSlot(session.start_time)) {
    if (!TIME_RE.test(time)) fail(back, t('cls.err.time'));
    if ((await liveBookings(supabase, sessionId)).length) fail(back, t('cls.session.timeLocked'));
    const duration = toMinutes(session.end_time) - toMinutes(session.start_time);
    const end = classEndTime(time, duration);
    if (!end) fail(back, t('cls.err.pastMidnight'));
    patch.start_time = time;
    patch.end_time = end;
  }

  const { error } = await supabase.from('class_sessions').update(patch).eq('id', sessionId);
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  if (capacity > session.capacity) {
    await fillFromWaitlist(business, { ...session, ...patch }, await teacherName(supabase, staffId));
  }
  revalidate();
  redirect(`${back}?saved=1`);
}

/** Cancel a class (every student is emailed) or reopen it. */
export async function setSessionStatus(sessionId: string, status: 'scheduled' | 'cancelled') {
  const { supabase, business, t } = await context();
  const back = `/classes/${sessionId}`;
  const session = await readSession(supabase, sessionId);
  if (!session) fail('/classes', t('cls.err.notFound'));
  if (session.status === status) redirect(back);

  const { error } = await supabase.from('class_sessions').update({ status }).eq('id', sessionId);
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  const teacher = await teacherName(supabase, session.staff_id);
  if (status === 'cancelled') {
    const bookings = await liveBookings(supabase, sessionId);
    await Promise.allSettled(
      bookings
        .filter((b) => b.guest_email)
        .map((b) => sendClassSessionCancelled(business, session, b, teacher))
    );
  } else {
    await fillFromWaitlist(business, { ...session, status }, teacher);
  }
  revalidate();
  redirect(`${back}?saved=1`);
}

/** Only a one-off class nobody booked can be deleted; anything else is cancelled. */
export async function deleteSession(sessionId: string) {
  const { supabase, t } = await context();
  const back = `/classes/${sessionId}`;
  const session = await readSession(supabase, sessionId);
  if (!session) fail('/classes', t('cls.err.notFound'));
  if (session.schedule_id || (await liveBookings(supabase, sessionId)).length) {
    fail(back, t('cls.err.hasBookings'));
  }
  const { error } = await supabase.from('class_sessions').delete().eq('id', sessionId);
  if (error) fail(back, t('cls.err.save', { message: error.message }));
  revalidate();
  redirect(`/classes?date=${session.date}`);
}

// ---------------------------------------------------------------------------
// Students in a class
// ---------------------------------------------------------------------------

/** Add a student by hand (phone, front desk). Full class: waiting list, unless forced. */
export async function addStudent(sessionId: string, formData: FormData) {
  const { supabase, business, t, today } = await context();
  const back = `/classes/${sessionId}`;
  const session = await readSession(supabase, sessionId);
  if (!session) fail('/classes', t('cls.err.notFound'));

  const name = text(formData, 'name');
  if (!name || name.length > 120) fail(back, t('cls.err.studentName'));

  const { data: created, error } = await createAdminClient()
    .rpc('book_class', {
      p_restaurant_id: business.id,
      p_session_id: session.id,
      p_guest_name: name,
      p_guest_phone: text(formData, 'phone').slice(0, 40),
      p_guest_email: text(formData, 'email').slice(0, 200),
      p_notes: text(formData, 'notes').slice(0, 1000) || null,
      p_source: 'manual',
      p_guest_lang: asLang(business.language),
      p_allow_waitlist: true,
      p_force: formData.get('force') === 'on',
      p_today: today,
    })
    .single<ClassBooking>();

  if (error || !created) {
    if (error?.message.includes('ALREADY_BOOKED')) fail(back, t('cls.err.already'));
    if (error?.message.includes('SESSION_CANCELLED')) fail(back, t('cls.err.sessionCancelled'));
    fail(back, t('cls.err.save', { message: error?.message ?? '' }));
  }

  if (created.guest_email) {
    const teacher = await teacherName(supabase, session.staff_id);
    if (created.status === 'waitlisted') {
      const position = waitlistPosition(created.id, await liveBookings(supabase, sessionId));
      await sendClassWaitlisted(business, session, created, position, teacher);
    } else {
      await sendClassConfirmation(business, session, created, teacher);
    }
  }

  revalidate();
  redirect(`${back}?${created.status === 'waitlisted' ? 'waitlisted=1' : 'saved=1'}`);
}

/** Take a student out of a class or off its waiting list; the next in line moves up. */
export async function removeBooking(bookingId: string, sessionId: string) {
  const { supabase, business, t } = await context();
  const back = `/classes/${sessionId}`;

  const { data: cancelled, error } = await supabase
    .from('class_bookings')
    .update({ status: 'cancelled' })
    .eq('id', bookingId)
    .eq('session_id', sessionId)
    .neq('status', 'cancelled')
    .select()
    .maybeSingle<ClassBooking>();
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  const session = await readSession(supabase, sessionId);
  if (cancelled && session) {
    const teacher = await teacherName(supabase, session.staff_id);
    if (cancelled.guest_email) await sendClassCancellation(business, session, cancelled, teacher);
    await fillFromWaitlist(business, session, teacher);
  }
  revalidate();
  redirect(`${back}?saved=1`);
}

/** Let someone in from the waiting list by hand, even over capacity. */
export async function promoteBooking(bookingId: string, sessionId: string) {
  const { supabase, business, t } = await context();
  const back = `/classes/${sessionId}`;

  const { data: promoted, error } = await supabase
    .from('class_bookings')
    .update({ status: 'confirmed', promoted_at: new Date().toISOString() })
    .eq('id', bookingId)
    .eq('session_id', sessionId)
    .eq('status', 'waitlisted')
    .select()
    .maybeSingle<ClassBooking>();
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  const session = await readSession(supabase, sessionId);
  if (promoted?.guest_email && session) {
    await sendClassPromoted(business, session, promoted, await teacherName(supabase, session.staff_id));
  }
  revalidate();
  redirect(`${back}?saved=1`);
}

/** Tap-to-toggle attendance on the class list (present / missed). */
export async function setAttendance(bookingId: string, sessionId: string, attendance: ClassAttendance) {
  const { supabase, t } = await context();
  const back = `/classes/${sessionId}`;

  const { data: booking } = await supabase
    .from('class_bookings')
    .select('attendance')
    .eq('id', bookingId)
    .maybeSingle<Pick<ClassBooking, 'attendance'>>();
  if (!booking) fail(back, t('cls.err.notFound'));

  const { error } = await supabase
    .from('class_bookings')
    .update({ attendance: booking.attendance === attendance ? null : attendance })
    .eq('id', bookingId);
  if (error) fail(back, t('cls.err.save', { message: error.message }));

  revalidatePath(back);
}
