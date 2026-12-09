// The group-classes product against the real STAGING database: the real
// public route handlers, the real schema of migrations 0007 + 0008, the real
// ensure_class_sessions() / book_class() / apply_class_enrollments() functions
// and real RLS. No email is sent (dummy Resend key, see setup.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { GET as getConfig } from '@/app/api/public/config/route';
import { GET as timetable } from '@/app/api/public/classes/sessions/route';
import { POST as bookClass } from '@/app/api/public/classes/bookings/route';
import {
  adminClient,
  anonClient,
  createFixtureOwner,
  createFixtureRestaurant,
  getRequest,
  isoDateFromNow,
  ownerClient,
  postJson,
  type Fixture,
  type OwnerFixture,
} from './helpers';

let admin: SupabaseClient;
let fx: Fixture;
let other: Fixture;
let owner: OwnerFixture;
let typeId = '';
let scheduleA = '';
let scheduleB = '';
let sessionA = '';
let sessionB = '';

// Two weekly slots three days from now (inside the 14-day booking horizon).
const classDay = isoDateFromNow(3);
const weekday = new Date(classDay + 'T00:00:00Z').getUTCDay();

const student = (n: number, overrides: Record<string, unknown> = {}) => ({
  restaurant: fx.restaurant.id,
  name: `Class Student ${n}`,
  phone: `+351 910 100 ${String(100 + n)}`,
  email: `class-student-${n}-${fx.run}@example.test`,
  lang: 'pt',
  ...overrides,
});

type Listed = { id: string; date: string; time: string; state: string; spotsLeft: number | null; name: string };
async function listed(): Promise<Listed[]> {
  const res = await timetable(getRequest('/api/public/classes/sessions', { restaurant: fx.restaurant.id }));
  const json = await res.json();
  expect(res.status, JSON.stringify(json)).toBe(200);
  return json.sessions;
}

beforeAll(async () => {
  admin = adminClient();
  fx = await createFixtureRestaurant({ business_type: 'classes', timezone: 'UTC', language: 'pt' } as never);
  other = await createFixtureRestaurant({ business_type: 'classes', timezone: 'UTC' } as never);
  owner = await createFixtureOwner(fx.restaurant.id, fx.run);

  const { data: type, error } = await admin
    .from('class_types')
    .insert({ restaurant_id: fx.restaurant.id, name: 'Pilates', duration_minutes: 60, capacity: 2 })
    .select('id')
    .single<{ id: string }>();
  if (error || !type) throw new Error(`could not seed class type: ${error?.message}`);
  typeId = type.id;

  const slot = async (time: string) => {
    const { data, error: e } = await admin
      .from('class_schedules')
      .insert({
        restaurant_id: fx.restaurant.id,
        class_type_id: typeId,
        day_of_week: weekday,
        start_time: time,
        start_date: isoDateFromNow(-1),
      })
      .select('id')
      .single<{ id: string }>();
    if (e || !data) throw new Error(`could not seed schedule: ${e?.message}`);
    return data.id;
  };
  scheduleA = await slot('10:00');
  scheduleB = await slot('18:00');
});

afterAll(async () => {
  await owner?.cleanup();
  await fx?.cleanup();
  await other?.cleanup();
});

describe('classes: timetable and bookings', () => {
  it('config tells the widget this business teaches classes', async () => {
    const res = await getConfig(getRequest('/api/public/config', { restaurant: fx.restaurant.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ businessType: 'classes', horizonDays: 14, showSpots: true });
  });

  it('turns the weekly timetable into bookable classes', async () => {
    const sessions = (await listed()).filter((s) => s.date === classDay);
    expect(sessions.map((s) => s.time)).toEqual(['10:00', '18:00']);
    expect(sessions.every((s) => s.state === 'open' && s.spotsLeft === 2 && s.name === 'Pilates')).toBe(true);
    [sessionA, sessionB] = sessions.map((s) => s.id);
  });

  it('confirms places until the class is full, then uses the waiting list', async () => {
    const results = [];
    for (const n of [1, 2, 3]) {
      const res = await bookClass(postJson('/api/public/classes/bookings', student(n, { session: sessionA })));
      const json = await res.json();
      expect(res.status, JSON.stringify(json)).toBe(201);
      results.push(json.booking);
    }
    expect(results.map((b) => b.status)).toEqual(['confirmed', 'confirmed', 'waitlisted']);
    expect(results[2].waitlistPosition).toBe(1);

    const full = (await listed()).find((s) => s.id === sessionA)!;
    expect(full).toMatchObject({ state: 'waitlist', spotsLeft: 0 });
  });

  it('refuses the same email twice in one class', async () => {
    const res = await bookClass(postJson('/api/public/classes/bookings', student(1, { session: sessionA })));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('ALREADY_BOOKED');
  });

  it('never goes over capacity when five students book at the same moment', async () => {
    const responses = await Promise.all(
      [11, 12, 13, 14, 15].map((n) =>
        bookClass(postJson('/api/public/classes/bookings', student(n, { session: sessionB })))
      )
    );
    const bookings = await Promise.all(responses.map(async (r) => (await r.json()).booking));
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(bookings.filter((b) => b.status === 'confirmed')).toHaveLength(2);
    expect(bookings.filter((b) => b.status === 'waitlisted')).toHaveLength(3);

    const { data } = await admin.from('class_bookings').select('status').eq('session_id', sessionB);
    expect((data ?? []).filter((b) => b.status === 'confirmed')).toHaveLength(2);
  });

  it('flags first-time students as new and promotes the waiting list in order', async () => {
    const { data: rows } = await admin
      .from('class_bookings')
      .select('id, guest_email, status, is_new')
      .eq('session_id', sessionA)
      .order('created_at');
    expect(rows!.every((b) => b.is_new)).toBe(true);

    await admin.from('class_bookings').update({ status: 'cancelled' }).eq('id', rows![0].id);
    const { data: promoted, error } = await admin.rpc('promote_class_waitlist', {
      p_restaurant_id: fx.restaurant.id,
      p_session_id: sessionA,
    });
    expect(error).toBeNull();
    expect(promoted).toEqual([expect.objectContaining({ id: rows![2].id, status: 'confirmed' })]);
  });

  it('does not offer or book classes of another business', async () => {
    const res = await bookClass(
      postJson('/api/public/classes/bookings', student(20, { restaurant: other.restaurant.id, session: sessionA }))
    );
    expect(res.status).toBe(404);
  });
});

describe('classes back office: students, fees and fixed places', () => {
  let studentId = '';

  it('keeps one student record per person who booked', async () => {
    const { data } = await admin
      .from('class_students')
      .select('id, email, match_key')
      .eq('restaurant_id', fx.restaurant.id);
    // 3 in the first class + 5 in the race = 8 different people.
    expect(data).toHaveLength(8);
    const first = data!.find((s) => s.email === student(1).email)!;
    expect(first.match_key).toBe(`e:${student(1).email}`);
    studentId = first.id;
  });

  it('records a plan and a payment, once per month', async () => {
    const { data: plan } = await admin
      .from('class_plans')
      .insert({ restaurant_id: fx.restaurant.id, name: '2x semana', price_cents: 4500 })
      .select('id')
      .single<{ id: string }>();
    await admin.from('class_students').update({ plan_id: plan!.id, member_since: isoDateFromNow(0) }).eq('id', studentId);

    const month = isoDateFromNow(0).slice(0, 7) + '-01';
    const payment = { restaurant_id: fx.restaurant.id, student_id: studentId, month, amount_cents: 4500, paid_on: isoDateFromNow(0), method: 'mbway' };
    expect((await admin.from('class_payments').insert(payment)).error).toBeNull();
    expect((await admin.from('class_payments').insert(payment)).error?.code).toBe('23505');
  });

  it('seats a student with a fixed weekly place in every coming class of that slot', async () => {
    // Student 1 was cancelled out of sessionA above; give them the slot for good.
    const { error } = await admin
      .from('class_enrollments')
      .insert({ restaurant_id: fx.restaurant.id, student_id: studentId, schedule_id: scheduleA });
    expect(error).toBeNull();

    const call = () =>
      admin.rpc('ensure_class_sessions', {
        p_restaurant_id: fx.restaurant.id,
        p_from: isoDateFromNow(0),
        p_to: isoDateFromNow(12),
      });
    expect((await call()).error).toBeNull();
    expect((await call()).error).toBeNull();

    const { data: sessions } = await admin.from('class_sessions').select('id').eq('schedule_id', scheduleA).order('date');
    const { data: places } = await admin
      .from('class_bookings')
      .select('session_id, status, source, is_new')
      .eq('restaurant_id', fx.restaurant.id)
      .not('enrollment_id', 'is', null);
    expect(sessions!.length).toBeGreaterThanOrEqual(2);
    expect(places).toHaveLength(sessions!.length);
    expect(places!.every((p) => p.status === 'confirmed' && p.source === 'manual' && !p.is_new)).toBe(true);
    expect(scheduleB).not.toBe('');
  });

  it('shows none of it to the public', async () => {
    const anon = anonClient();
    for (const table of ['class_bookings', 'class_students', 'class_plans', 'class_payments', 'class_enrollments', 'class_sessions']) {
      const { data } = await anon.from(table).select('id').limit(5);
      expect(data ?? [], table).toEqual([]);
    }
    for (const fn of ['apply_class_enrollments', 'ensure_class_sessions']) {
      const { error } = await anon.rpc(fn, { p_restaurant_id: fx.restaurant.id, p_from: isoDateFromNow(0), p_to: isoDateFromNow(1) });
      expect(error, fn).not.toBeNull();
    }
    const payload = JSON.stringify(await listed());
    expect(payload).not.toContain('example.test');
    expect(payload).not.toContain('4500');
  });

  it('lets the owner manage their own students and fees, and nobody else\'s', async () => {
    const mine = await ownerClient(owner);
    const { data: students } = await mine.from('class_students').select('restaurant_id');
    expect(students!.length).toBe(8);
    expect(students!.every((s) => s.restaurant_id === fx.restaurant.id)).toBe(true);
    expect((await mine.from('class_payments').select('id')).data).toHaveLength(1);

    const hijack = await mine.from('class_students').insert({ restaurant_id: other.restaurant.id, name: 'Hijack' });
    expect(hijack.error?.code).toBe('42501');
    // The functions are for the server only, even for a signed-in owner.
    const { error } = await mine.rpc('apply_class_enrollments', {
      p_restaurant_id: fx.restaurant.id,
      p_from: isoDateFromNow(0),
      p_to: isoDateFromNow(1),
    });
    expect(error).not.toBeNull();
  });
});
