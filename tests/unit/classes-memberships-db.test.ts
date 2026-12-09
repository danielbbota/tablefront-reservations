// Database behaviour of migration 0008 (students, monthly fees, fixed weekly
// places), proven against a real in-process Postgres with every migration
// applied (tests/helpers/pglite).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asRole, migratedDatabase, pgError } from '../helpers/pglite';

let db: PGlite;

type Tenant = { id: string; owner: string; type: string };
const A: Tenant = { id: '', owner: '', type: '' };
const B: Tenant = { id: '', owner: '', type: '' };

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const all = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

// apply_class_enrollments works from the real "today"; build dates around it.
const iso = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};
const dow = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();

async function seedTenant(target: Tenant, slug: string) {
  target.id = (
    await one<{ id: string }>(
      `insert into restaurants (name, slug, business_type, timezone, language) values ($1, $1, 'classes', 'UTC', 'pt') returning id`,
      [slug]
    )
  ).id;
  target.owner = (
    await one<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [`${slug}@example.test`])
  ).id;
  await db.query(`insert into owners (id, restaurant_id, email) values ($1, $2, $3)`, [
    target.owner,
    target.id,
    `${slug}@example.test`,
  ]);
  target.type = (
    await one<{ id: string }>(
      `insert into class_types (restaurant_id, name, duration_minutes, capacity) values ($1, 'Pilates', 60, 2) returning id`,
      [target.id]
    )
  ).id;
}

const schedule = async (tenant: Tenant, date: string, time = '18:00') =>
  (
    await one<{ id: string }>(
      `insert into class_schedules (restaurant_id, class_type_id, day_of_week, start_time, start_date)
       values ($1, $2, $3, $4, $5) returning id`,
      [tenant.id, tenant.type, dow(date), time, iso(-30)]
    )
  ).id;

const student = async (tenant: Tenant, name: string, email: string, phone = '') =>
  (
    await one<{ id: string }>(
      `insert into class_students (restaurant_id, name, email, phone) values ($1, $2, $3, $4) returning id`,
      [tenant.id, name, email, phone]
    )
  ).id;

const book = (tenant: Tenant, sessionId: string, name: string, email: string, phone = '') =>
  db.query<{ id: string; status: string }>(
    `select * from book_class($1,$2,$3,$4,$5,null,'widget','pt',true,false,$6)`,
    [tenant.id, sessionId, name, phone, email, iso(0)]
  );

const bookingsOf = (sessionId: string) =>
  all<{ guest_email: string; status: string; enrollment_id: string | null; source: string; is_new: boolean }>(
    `select guest_email, status, enrollment_id, source, is_new from class_bookings where session_id = $1 order by created_at, id`,
    [sessionId]
  );

beforeAll(async () => {
  db = await migratedDatabase();
  await seedTenant(A, 'fees-a');
  await seedTenant(B, 'fees-b');
}, 60_000);

describe('student records', () => {
  it('gives every new business the default due day', async () => {
    const r = await one<{ class_fee_due_day: number }>(`select class_fee_due_day from restaurants where id = $1`, [A.id]);
    expect(r.class_fee_due_day).toBe(8);
    expect((await pgError(() => db.query(`update restaurants set class_fee_due_day = 31 where id = $1`, [A.id]))).code).toBe('23514');
  });

  it('recognises a person by email first, then by phone digits', async () => {
    const key = async (email: string, phone: string) =>
      (await one<{ k: string | null }>(`select class_student_key($1, $2) as k`, [email, phone])).k;
    expect(await key(' Ada@Example.test ', '+351 912 000 111')).toBe('e:ada@example.test');
    expect(await key('', '+351 912 000 111')).toBe('p:351912000111');
    expect(await key('', '12')).toBeNull();
  });

  it('creates one student per person from their bookings, never a duplicate', async () => {
    const s1 = (await one<{ id: string }>(
      `insert into class_sessions (restaurant_id, class_type_id, date, start_time, end_time, capacity, class_name)
       values ($1, $2, $3, '10:00', '11:00', 5, 'Pilates') returning id`,
      [A.id, A.type, iso(3)]
    )).id;
    const s2 = (await one<{ id: string }>(
      `insert into class_sessions (restaurant_id, class_type_id, date, start_time, end_time, capacity, class_name)
       values ($1, $2, $3, '10:00', '11:00', 5, 'Pilates') returning id`,
      [A.id, A.type, iso(4)]
    )).id;
    await book(A, s1, 'Ada', 'ada@example.test', '+351 900 000 001');
    await book(A, s2, 'Ada L.', 'ADA@example.test');
    await book(A, s1, 'Phone Only', '', '+351 900 000 002');
    await book(A, s1, 'Nobody', '', '');

    const rows = await all<{ name: string; match_key: string }>(
      `select name, match_key from class_students where restaurant_id = $1 order by match_key`,
      [A.id]
    );
    expect(rows).toEqual([
      { name: 'Ada', match_key: 'e:ada@example.test' },
      { name: 'Phone Only', match_key: 'p:351900000002' },
    ]);
  });

  it('refuses two students with the same contact, but allows several without any', async () => {
    await student(A, 'Kid One', '');
    await student(A, 'Kid Two', '');
    expect((await pgError(() => student(A, 'Ada again', 'ada@example.test'))).code).toBe('23505');
    // The same person can be a student of another studio.
    await student(B, 'Ada', 'ada@example.test');
  });
});

describe('plans and payments', () => {
  it('records one payment per student per month', async () => {
    const plan = (await one<{ id: string }>(
      `insert into class_plans (restaurant_id, name, price_cents) values ($1, '2x semana', 4500) returning id`,
      [A.id]
    )).id;
    const s = await student(A, 'Payer', 'payer@example.test');
    await db.query(`update class_students set plan_id = $2, member_since = '2030-01-10' where id = $1`, [s, plan]);

    const pay = (month: string) =>
      db.query(
        `insert into class_payments (restaurant_id, student_id, month, amount_cents, paid_on, method)
         values ($1, $2, $3, 4500, '2030-01-05', 'mbway')`,
        [A.id, s, month]
      );
    await pay('2030-01-01');
    await pay('2030-02-01');
    expect((await pgError(() => pay('2030-01-01'))).code).toBe('23505');
    expect((await pgError(() => pay('2030-03-15'))).code).toBe('23514');
    expect(
      (await pgError(() =>
        db.query(
          `insert into class_payments (restaurant_id, student_id, month, amount_cents, paid_on, method)
           values ($1, $2, '2030-04-01', 100, '2030-04-01', 'bitcoin')`,
          [A.id, s]
        )
      )).code
    ).toBe('23514');
  });

  it('keeps the student when their plan is deleted, and drops payments with the student', async () => {
    const plan = (await one<{ id: string }>(
      `insert into class_plans (restaurant_id, name, price_cents) values ($1, 'Livre', 6000) returning id`,
      [A.id]
    )).id;
    const s = await student(A, 'Leaver', 'leaver@example.test');
    await db.query(`update class_students set plan_id = $2 where id = $1`, [s, plan]);
    await db.query(
      `insert into class_payments (restaurant_id, student_id, month, amount_cents, paid_on) values ($1, $2, '2030-05-01', 6000, '2030-05-02')`,
      [A.id, s]
    );
    await db.query(`delete from class_plans where id = $1`, [plan]);
    expect((await one<{ plan_id: string | null }>(`select plan_id from class_students where id = $1`, [s])).plan_id).toBeNull();
    await db.query(`delete from class_students where id = $1`, [s]);
    expect(await all(`select 1 from class_payments where student_id = $1`, [s])).toHaveLength(0);
  });

  it('refuses a plan, payment or fixed place that points at another tenant', async () => {
    const planB = (await one<{ id: string }>(
      `insert into class_plans (restaurant_id, name, price_cents) values ($1, 'B plan', 1000) returning id`,
      [B.id]
    )).id;
    const sA = await student(A, 'Cross', 'cross@example.test');
    expect((await pgError(() => db.query(`update class_students set plan_id = $2 where id = $1`, [sA, planB]))).code).toBe('23503');
    expect(
      (await pgError(() =>
        db.query(
          `insert into class_payments (restaurant_id, student_id, month, amount_cents, paid_on) values ($1, $2, '2030-06-01', 1, '2030-06-01')`,
          [B.id, sA]
        )
      )).code
    ).toBe('23503');
    const schedB = await schedule(B, iso(2));
    expect(
      (await pgError(() =>
        db.query(`insert into class_enrollments (restaurant_id, student_id, schedule_id) values ($1, $2, $3)`, [A.id, sA, schedB])
      )).code
    ).toBe('23503');
  });
});

describe('fixed weekly places', () => {
  it('books the student into every future session of the slot, once', async () => {
    const day = iso(2);
    const sched = await schedule(A, day, '07:00');
    const s = await student(A, 'Fixed Fay', 'fay@example.test', '+351 900 000 010');
    const enrol = (await one<{ id: string }>(
      `insert into class_enrollments (restaurant_id, student_id, schedule_id) values ($1, $2, $3) returning id`,
      [A.id, s, sched]
    )).id;

    await db.query(`select ensure_class_sessions($1, $2, $3)`, [A.id, iso(-7), iso(16)]);
    await db.query(`select ensure_class_sessions($1, $2, $3)`, [A.id, iso(-7), iso(16)]);

    const rows = await all<{ date: string; status: string; source: string; is_new: boolean; guest_lang: string }>(
      `select s.date::text as date, b.status, b.source, b.is_new, b.guest_lang
         from class_bookings b join class_sessions s on s.id = b.session_id
        where b.enrollment_id = $1 order by s.date`,
      [enrol]
    );
    // Sessions exist for the past week too, but nobody is booked into the past.
    expect(rows.map((r) => r.date)).toEqual([day, iso(9), iso(16)]);
    expect(rows.every((r) => r.status === 'confirmed' && r.source === 'manual' && !r.is_new && r.guest_lang === 'pt')).toBe(true);
  });

  it('does not bring back a place the student cancelled, nor double a place they booked themselves', async () => {
    const day = iso(3);
    const sched = await schedule(A, day, '08:00');
    await db.query(`select ensure_class_sessions($1, $2, $3)`, [A.id, iso(0), iso(10)]);
    const [first, second] = await all<{ id: string }>(
      `select id from class_sessions where schedule_id = $1 order by date`,
      [sched]
    );

    const s = await student(A, 'Gil', 'gil@example.test');
    await book(A, second.id, 'Gil', 'GIL@example.test');
    await db.query(`insert into class_enrollments (restaurant_id, student_id, schedule_id) values ($1, $2, $3)`, [A.id, s, sched]);
    await db.query(`select ensure_class_sessions($1, $2, $3)`, [A.id, iso(0), iso(10)]);

    expect((await bookingsOf(first.id)).map((b) => b.status)).toEqual(['confirmed']);
    expect(await bookingsOf(second.id)).toHaveLength(1);
    expect((await bookingsOf(second.id))[0].enrollment_id).toBeNull();

    await db.query(`update class_bookings set status = 'cancelled' where session_id = $1`, [first.id]);
    await db.query(`select ensure_class_sessions($1, $2, $3)`, [A.id, iso(0), iso(10)]);
    expect((await bookingsOf(first.id)).map((b) => b.status)).toEqual(['cancelled']);
  });

  it('seats a fixed student even in a full class, and skips cancelled classes and inactive students', async () => {
    const day = iso(4);
    const sched = await schedule(A, day, '09:00');
    await db.query(`select ensure_class_sessions($1, $2, $3)`, [A.id, iso(0), iso(12)]);
    const [first, second] = await all<{ id: string }>(
      `select id from class_sessions where schedule_id = $1 order by date`,
      [sched]
    );
    await book(A, first.id, 'One', 'one@example.test');
    await book(A, first.id, 'Two', 'two@example.test');
    await db.query(`update class_sessions set status = 'cancelled' where id = $1`, [second.id]);

    const regular = await student(A, 'Regular', 'regular@example.test');
    const gone = await student(A, 'Gone', 'gone@example.test');
    await db.query(`update class_students set active = false where id = $1`, [gone]);
    for (const id of [regular, gone]) {
      await db.query(`insert into class_enrollments (restaurant_id, student_id, schedule_id) values ($1, $2, $3)`, [A.id, id, sched]);
    }
    const added = await one<{ n: number }>(`select apply_class_enrollments($1, $2, $3) as n`, [A.id, iso(0), iso(12)]);
    expect(added.n).toBe(1);
    expect((await bookingsOf(first.id)).map((b) => `${b.guest_email}:${b.status}`)).toEqual([
      'one@example.test:confirmed',
      'two@example.test:confirmed',
      'regular@example.test:confirmed',
    ]);
    expect(await bookingsOf(second.id)).toHaveLength(0);
  });

  it('forgets the fixed place when the timetable slot or the student is deleted, keeping past bookings', async () => {
    const sched = await schedule(A, iso(5), '06:00');
    const s = await student(A, 'Temp', 'temp@example.test');
    await db.query(`insert into class_enrollments (restaurant_id, student_id, schedule_id) values ($1, $2, $3)`, [A.id, s, sched]);
    await db.query(`select ensure_class_sessions($1, $2, $3)`, [A.id, iso(0), iso(6)]);
    await db.query(`delete from class_students where id = $1`, [s]);
    const rows = await all<{ enrollment_id: string | null }>(
      `select b.enrollment_id from class_bookings b join class_sessions cs on cs.id = b.session_id where cs.schedule_id = $1`,
      [sched]
    );
    expect(rows).toEqual([{ enrollment_id: null }]);
  });
});

describe('tenant isolation and grants', () => {
  it('lets an owner see and write only their own students, plans, payments and fixed places', async () => {
    await asRole(db, 'authenticated', A.owner, async () => {
      for (const table of ['class_plans', 'class_students', 'class_payments', 'class_enrollments']) {
        const { rows } = await db.query<{ restaurant_id: string }>(`select restaurant_id from ${table}`);
        expect(rows.every((r) => r.restaurant_id === A.id)).toBe(true);
      }
      const err = await pgError(() =>
        db.query(`insert into class_students (restaurant_id, name) values ($1, 'Hijack')`, [B.id])
      );
      expect(err.code).toBe('42501');
    });
  });

  it('shows nothing at all to the public', async () => {
    await asRole(db, 'anon', null, async () => {
      for (const table of ['class_plans', 'class_students', 'class_payments', 'class_enrollments']) {
        expect((await db.query(`select 1 from ${table}`)).rows).toHaveLength(0);
      }
    });
  });

  it('keeps apply_class_enrollments away from anon and signed-in owners', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      await asRole(db, role, role === 'authenticated' ? A.owner : null, async () => {
        expect(
          (await pgError(() => db.query(`select apply_class_enrollments($1, $2, $3)`, [A.id, iso(0), iso(1)]))).code
        ).toBe('42501');
      });
    }
  });

  it('still lets an owner add a booking by hand (the student trigger runs for them)', async () => {
    const sess = (await one<{ id: string }>(
      `insert into class_sessions (restaurant_id, class_type_id, date, start_time, end_time, capacity, class_name)
       values ($1, $2, $3, '12:00', '13:00', 5, 'Pilates') returning id`,
      [A.id, A.type, iso(6)]
    )).id;
    await asRole(db, 'authenticated', A.owner, async () => {
      await db.query(
        `insert into class_bookings (restaurant_id, session_id, guest_name, guest_email, source) values ($1, $2, 'By Hand', 'byhand@example.test', 'manual')`,
        [A.id, sess]
      );
    });
    expect(await all(`select 1 from class_students where restaurant_id = $1 and match_key = 'e:byhand@example.test'`, [A.id])).toHaveLength(1);
  });
});
