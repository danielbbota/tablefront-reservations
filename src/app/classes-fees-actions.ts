'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { nowInTimezone } from '@/lib/availability';
import { isRealDate, UUID_RE } from '@/lib/appointments/data';
import { ensureUpcomingSessions, fillFromWaitlist } from '@/lib/classes/data';
import { PAYMENT_METHODS, parseMonth } from '@/lib/classes/fees';
import { asLang, getT } from '@/lib/i18n';
import { parseMoney } from '@/lib/money';
import type {
  ClassBooking,
  ClassEnrollment,
  ClassPayment,
  ClassPaymentMethod,
  ClassSession,
  ClassStudent,
  Restaurant,
  Staff,
} from '@/lib/types';

/**
 * Back-office actions of the classes product: students, monthly plans,
 * recorded payments and fixed weekly places. Everything goes through the
 * owner's cookie client, so RLS scopes it to the owner's own business; the
 * tables have no public policy at all. No money moves here — a "payment" is
 * a note that the studio was paid outside the platform.
 *
 * Form-bound actions return void; feedback flows via redirect query params.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

/** The "active" switch posts a hidden "off" plus "on" when ticked; a form without it means active. */
function activeOf(formData: FormData): boolean {
  const values = formData.getAll('active');
  return values.length === 0 || values.includes('on');
}

/** Where a form came from; only ever a page of this product. */
function backTo(formData: FormData, fallback: string): string {
  const raw = text(formData, 'back');
  return /^\/classes\/[a-z0-9/?=&-]*$/i.test(raw) && !raw.includes('//') ? raw : fallback;
}

function touch() {
  revalidatePath('/classes/fees');
  revalidatePath('/classes/students');
  revalidatePath('/classes/summary');
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

export async function savePlan(formData: FormData) {
  const { supabase, business, t } = await context();
  const back = '/classes/fees';
  const id = text(formData, 'id');
  const name = text(formData, 'name');
  const price = parseMoney(formData.get('price'));
  if (!name || name.length > 120) fail(back, t('fee.err.name'));
  if (price === null) fail(back, t('fee.err.price'));

  const values = { name, price_cents: price, active: activeOf(formData) };
  const { error } = id
    ? UUID_RE.test(id)
      ? await supabase.from('class_plans').update(values).eq('id', id)
      : { error: { message: 'bad id' } }
    : await supabase.from('class_plans').insert({ ...values, restaurant_id: business.id });
  if (error) fail(back, t('fee.err.generic'));
  touch();
  redirect(`${back}?saved=1`);
}

/** Students on the plan keep their record and simply have no plan any more. */
export async function deletePlan(planId: string) {
  const { supabase, t } = await context();
  const { error } = await supabase.from('class_plans').delete().eq('id', planId);
  if (error) fail('/classes/fees', t('fee.err.generic'));
  touch();
  redirect('/classes/fees?saved=1');
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

export async function saveStudent(formData: FormData) {
  const { supabase, business, t, today } = await context();
  const id = text(formData, 'id');
  if (id && !UUID_RE.test(id)) redirect('/classes/students');
  const back = id ? `/classes/students/${id}` : '/classes/students?add=1';

  const name = text(formData, 'name');
  const email = text(formData, 'email');
  const phone = text(formData, 'phone');
  const notes = text(formData, 'notes').slice(0, 2000) || null;
  const planId = text(formData, 'planId');
  const feeRaw = text(formData, 'fee');
  const since = text(formData, 'memberSince');

  if (!name || name.length > 120) fail(back, t('fee.err.name'));
  if (email && (!EMAIL_RE.test(email) || email.length > 200)) fail(back, t('fee.err.email'));
  if (phone.length > 40) fail(back, t('fee.err.generic'));
  if (planId && !UUID_RE.test(planId)) fail(back, t('fee.err.generic'));
  const fee = feeRaw === '' ? null : parseMoney(feeRaw);
  if (feeRaw !== '' && fee === null) fail(back, t('fee.err.price'));
  if (since && !isRealDate(since)) fail(back, t('fee.err.date'));

  if (planId) {
    const { data: plan } = await supabase.from('class_plans').select('id').eq('id', planId).maybeSingle<{ id: string }>();
    if (!plan) fail(back, t('fee.err.generic'));
  }

  const values = {
    name,
    email,
    phone,
    notes,
    plan_id: planId || null,
    fee_cents: fee,
    // A student with a fee is charged from some month on: today's, unless told otherwise.
    member_since: since || (planId || fee != null ? today : null),
    active: activeOf(formData),
  };

  const result = id
    ? await supabase.from('class_students').update(values).eq('id', id).select('id').maybeSingle<{ id: string }>()
    : await supabase
        .from('class_students')
        .insert({ ...values, restaurant_id: business.id })
        .select('id')
        .maybeSingle<{ id: string }>();
  if (result.error) {
    // 23505: another student already has this email (or phone).
    fail(back, t(result.error.code === '23505' ? 'fee.err.duplicate' : 'fee.err.generic'));
  }
  if (!result.data) redirect('/classes/students');
  // A student who left gives their fixed places back to the class.
  if (id && !values.active) {
    await refill(supabase, business, await cancelFixedBookings(supabase, { student_id: id }, today));
  }
  touch();
  redirect(`/classes/students/${result.data.id}?saved=1`);
}

/** Removes the record, its payments and fixed places. Past bookings stay in each class. */
export async function deleteStudent(studentId: string) {
  const { supabase, business, t, today } = await context();
  if (!UUID_RE.test(studentId)) redirect('/classes/students');
  const freed = await cancelFixedBookings(supabase, { student_id: studentId }, today);
  const { error } = await supabase.from('class_students').delete().eq('id', studentId);
  if (error) fail(`/classes/students/${studentId}`, t('fee.err.generic'));
  await refill(supabase, business, freed);
  touch();
  redirect('/classes/students?deleted=1');
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

export async function recordPayment(studentId: string, formData: FormData) {
  const { supabase, business, t, today } = await context();
  const back = backTo(formData, `/classes/students/${studentId}`);
  if (!UUID_RE.test(studentId)) fail(back, t('fee.err.generic'));

  const month = parseMonth(text(formData, 'month'));
  const amount = parseMoney(formData.get('amount'));
  const paidOn = text(formData, 'paidOn') || today;
  const method = text(formData, 'method') as ClassPaymentMethod;
  const note = text(formData, 'note').slice(0, 300) || null;
  if (!month) fail(back, t('fee.err.month'));
  if (amount === null) fail(back, t('fee.err.price'));
  if (!isRealDate(paidOn)) fail(back, t('fee.err.date'));
  if (!PAYMENT_METHODS.includes(method)) fail(back, t('fee.err.method'));

  const { data: student } = await supabase
    .from('class_students')
    .select('id')
    .eq('id', studentId)
    .maybeSingle<Pick<ClassStudent, 'id'>>();
  if (!student) fail(back, t('fee.err.generic'));

  const { error } = await supabase.from('class_payments').insert({
    restaurant_id: business.id,
    student_id: student.id,
    month,
    amount_cents: amount,
    paid_on: paidOn,
    method,
    note,
  });
  if (error) fail(back, t(error.code === '23505' ? 'fee.err.paid' : 'fee.err.generic'));
  touch();
  revalidatePath(`/classes/students/${studentId}`);
  redirect(`${back}${back.includes('?') ? '&' : '?'}saved=1`);
}

/** Recorded by mistake: the month goes back to unpaid. */
export async function undoPayment(paymentId: string, formData: FormData) {
  const { supabase, t } = await context();
  const back = backTo(formData, '/classes/fees');
  if (!UUID_RE.test(paymentId)) fail(back, t('fee.err.generic'));
  const { data, error } = await supabase
    .from('class_payments')
    .delete()
    .eq('id', paymentId)
    .select('student_id')
    .maybeSingle<Pick<ClassPayment, 'student_id'>>();
  if (error) fail(back, t('fee.err.generic'));
  touch();
  if (data) revalidatePath(`/classes/students/${data.student_id}`);
  redirect(`${back}${back.includes('?') ? '&' : '?'}saved=1`);
}

// ---------------------------------------------------------------------------
// Fixed weekly places
// ---------------------------------------------------------------------------

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

/**
 * Cancel the future places that came from fixed weekly places (one
 * enrollment, or all of a student's). Returns the sessions that now have a
 * free place. No email goes to the student: the studio did this with them.
 */
async function cancelFixedBookings(
  supabase: Supabase,
  filter: { id: string } | { student_id: string },
  today: string
): Promise<ClassSession[]> {
  let query = supabase.from('class_enrollments').select('id');
  query = 'id' in filter ? query.eq('id', filter.id) : query.eq('student_id', filter.student_id);
  const { data: enrollments } = await query.returns<Pick<ClassEnrollment, 'id'>[]>();
  const ids = (enrollments ?? []).map((e) => e.id);
  if (!ids.length) return [];

  const { data: bookings } = await supabase
    .from('class_bookings')
    .select('id, session_id')
    .in('enrollment_id', ids)
    .eq('status', 'confirmed')
    .returns<Pick<ClassBooking, 'id' | 'session_id'>[]>();
  if (!bookings?.length) return [];

  const { data: sessions } = await supabase
    .from('class_sessions')
    .select('*')
    .in('id', bookings.map((b) => b.session_id))
    .gte('date', today)
    .returns<ClassSession[]>();
  const future = sessions ?? [];
  const futureIds = new Set(future.map((s) => s.id));
  const toCancel = bookings.filter((b) => futureIds.has(b.session_id)).map((b) => b.id);
  if (!toCancel.length) return [];

  await supabase.from('class_bookings').update({ status: 'cancelled' }).in('id', toCancel);
  return future;
}

/** Hand the freed places to each session's waiting list. */
async function refill(supabase: Supabase, business: Restaurant, sessions: ClassSession[]) {
  if (!sessions.length) return;
  const { data: staff } = await supabase.from('staff').select('id, name').returns<Pick<Staff, 'id' | 'name'>[]>();
  const names = new Map((staff ?? []).map((s) => [s.id, s.name]));
  for (const session of sessions.filter((s) => s.status === 'scheduled')) {
    await fillFromWaitlist(business, session, session.staff_id ? names.get(session.staff_id) : null);
  }
  revalidatePath('/classes');
}

export async function addEnrollment(studentId: string, formData: FormData) {
  const { supabase, business, t } = await context();
  const back = `/classes/students/${studentId}`;
  const scheduleId = text(formData, 'scheduleId');
  if (!UUID_RE.test(studentId) || !UUID_RE.test(scheduleId)) fail(back, t('fee.err.schedule'));

  // Both read under RLS: proves the student and the slot are the owner's.
  const [{ data: student }, { data: schedule }] = await Promise.all([
    supabase.from('class_students').select('id').eq('id', studentId).maybeSingle<{ id: string }>(),
    supabase.from('class_schedules').select('id').eq('id', scheduleId).maybeSingle<{ id: string }>(),
  ]);
  if (!student || !schedule) fail(back, t('fee.err.schedule'));

  const { error } = await supabase
    .from('class_enrollments')
    .insert({ restaurant_id: business.id, student_id: student.id, schedule_id: schedule.id });
  if (error && error.code !== '23505') fail(back, t('fee.err.generic'));

  // Seat them in the classes that already exist on the timetable.
  await ensureUpcomingSessions(business);
  revalidatePath('/classes');
  revalidatePath(back);
  redirect(`${back}?saved=1`);
}

export async function removeEnrollment(enrollmentId: string, studentId: string) {
  const { supabase, business, t, today } = await context();
  const back = `/classes/students/${studentId}`;
  if (!UUID_RE.test(enrollmentId)) fail(back, t('fee.err.generic'));
  const freed = await cancelFixedBookings(supabase, { id: enrollmentId }, today);
  const { error } = await supabase.from('class_enrollments').delete().eq('id', enrollmentId);
  if (error) fail(back, t('fee.err.generic'));
  await refill(supabase, business, freed);
  revalidatePath(back);
  redirect(`${back}?saved=1`);
}
