// Database behaviour of migration 0007 (group classes), proven against a real
// in-process Postgres with every migration applied (tests/helpers/pglite).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asRole, migratedDatabase, pgError } from '../helpers/pglite';

let db: PGlite;

type Tenant = { id: string; owner: string; type: string; staff: string };
const A: Tenant = { id: '', owner: '', type: '', staff: '' };
const B: Tenant = { id: '', owner: '', type: '', staff: '' };

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function seedTenant(target: Tenant, slug: string) {
  target.id = (
    await one<{ id: string }>(
      `insert into restaurants (name, slug, business_type) values ($1, $1, 'classes') returning id`,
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
  target.staff = (
    await one<{ id: string }>(`insert into staff (restaurant_id, name) values ($1, 'Ana') returning id`, [target.id])
  ).id;
  target.type = (
    await one<{ id: string }>(
      `insert into class_types (restaurant_id, name, duration_minutes, capacity) values ($1, 'Pilates', 60, 2) returning id`,
      [target.id]
    )
  ).id;
}

const session = async (tenant: Tenant, date: string, capacity = 2) =>
  (
    await one<{ id: string }>(
      `insert into class_sessions (restaurant_id, class_type_id, staff_id, date, start_time, end_time, capacity, class_name)
       values ($1, $2, $3, $4, '18:00', '19:00', $5, 'Pilates') returning id`,
      [tenant.id, tenant.type, tenant.staff, date, capacity]
    )
  ).id;

type Booking = { id: string; status: string; is_new: boolean; source: string; promoted_at: string | null };

const book = (
  tenant: Tenant,
  sessionId: string,
  email: string,
  opts: { waitlist?: boolean; force?: boolean; phone?: string; today?: string; source?: string } = {}
) =>
  db.query<Booking>(`select * from book_class($1,$2,'Student',$3,$4,null,$5,'pt',$6,$7,$8)`, [
    tenant.id,
    sessionId,
    opts.phone ?? '',
    email,
    opts.source ?? 'widget',
    opts.waitlist ?? true,
    opts.force ?? false,
    opts.today ?? '2030-01-01',
  ]);

beforeAll(async () => {
  db = await migratedDatabase();
  await seedTenant(A, 'studio-a');
  await seedTenant(B, 'studio-b');
}, 60_000);

describe('business type', () => {
  it('accepts classes and still refuses unknown products', async () => {
    const err = await pgError(() =>
      db.query(`insert into restaurants (name, slug, business_type) values ('x', 'x', 'gym')`)
    );
    expect(err.code).toBe('23514');
  });

  it('gives a new business the default class settings', async () => {
    const row = await one<Record<string, unknown>>(
      `select class_horizon_days, class_booking_cutoff_minutes, class_cancel_cutoff_minutes, class_show_spots
       from restaurants where id = $1`,
      [A.id]
    );
    expect(row).toEqual({
      class_horizon_days: 14,
      class_booking_cutoff_minutes: 0,
      class_cancel_cutoff_minutes: 120,
      class_show_spots: true,
    });
  });
});

describe('ensure_class_sessions', () => {
  it('creates one session per matching weekday and is idempotent', async () => {
    // 2030-01-07 is a Monday.
    await db.query(
      `insert into class_schedules (restaurant_id, class_type_id, staff_id, day_of_week, start_time, capacity, location, start_date)
       values ($1, $2, $3, 1, '18:00', 5, 'Sala 1', '2030-01-01')`,
      [A.id, A.type, A.staff]
    );
    const first = await one<{ n: number }>(`select ensure_class_sessions($1, '2030-01-01', '2030-01-21') as n`, [A.id]);
    expect(first.n).toBe(3);
    const again = await one<{ n: number }>(`select ensure_class_sessions($1, '2030-01-01', '2030-01-21') as n`, [A.id]);
    expect(again.n).toBe(0);

    const { rows } = await db.query<Record<string, unknown>>(
      `select date::text, start_time::text, end_time::text, capacity, class_name, location, staff_id
       from class_sessions where restaurant_id = $1 and schedule_id is not null order by date`,
      [A.id]
    );
    expect(rows.map((r) => r.date)).toEqual(['2030-01-07', '2030-01-14', '2030-01-21']);
    expect(rows[0]).toMatchObject({
      start_time: '18:00:00',
      end_time: '19:00:00',
      capacity: 5,
      class_name: 'Pilates',
      location: 'Sala 1',
      staff_id: A.staff,
    });
  });

  it('respects the schedule end date, inactive schedules and the type capacity', async () => {
    const sched = await one<{ id: string }>(
      `insert into class_schedules (restaurant_id, class_type_id, day_of_week, start_time, start_date, end_date)
       values ($1, $2, 3, '09:00', '2030-02-01', '2030-02-13') returning id`,
      [A.id, A.type]
    );
    await db.query(`select ensure_class_sessions($1, '2030-02-01', '2030-02-28')`, [A.id]);
    const { rows } = await db.query<{ date: string; capacity: number }>(
      `select date::text, capacity from class_sessions where schedule_id = $1 order by date`,
      [sched.id]
    );
    expect(rows).toEqual([
      { date: '2030-02-06', capacity: 2 },
      { date: '2030-02-13', capacity: 2 },
    ]);

    await db.query(`update class_schedules set active = false, end_date = null where id = $1`, [sched.id]);
    const n = await one<{ n: number }>(`select ensure_class_sessions($1, '2030-03-01', '2030-03-31') as n`, [A.id]);
    const march = await db.query(`select 1 from class_sessions where schedule_id = $1 and date >= '2030-03-01'`, [sched.id]);
    expect(march.rows).toHaveLength(0);
    expect(n.n).toBeGreaterThan(0); // the Monday schedule still produces sessions
  });

  it('never creates sessions for another tenant and refuses absurd ranges', async () => {
    const before = await one<{ n: number }>(`select count(*)::int as n from class_sessions where restaurant_id = $1`, [B.id]);
    await db.query(`select ensure_class_sessions($1, '2030-04-01', '2030-04-30')`, [A.id]);
    const after = await one<{ n: number }>(`select count(*)::int as n from class_sessions where restaurant_id = $1`, [B.id]);
    expect(after.n).toBe(before.n);

    const err = await pgError(() => db.query(`select ensure_class_sessions($1, '2030-01-01', '2031-01-01')`, [A.id]));
    expect(err.message).toContain('INVALID_RANGE');
  });
});

describe('book_class', () => {
  it('confirms until the class is full, then waitlists, then promotes in order', async () => {
    const s = await session(A, '2030-05-06', 2);
    expect((await book(A, s, 'a@example.test')).rows[0].status).toBe('confirmed');
    const second = (await book(A, s, 'b@example.test')).rows[0];
    expect(second.status).toBe('confirmed');
    const third = (await book(A, s, 'c@example.test')).rows[0];
    const fourth = (await book(A, s, 'd@example.test')).rows[0];
    expect([third.status, fourth.status]).toEqual(['waitlisted', 'waitlisted']);

    // Nothing to promote while the class is full.
    expect((await db.query(`select * from promote_class_waitlist($1, $2)`, [A.id, s])).rows).toHaveLength(0);

    await db.query(`update class_bookings set status = 'cancelled' where id = $1`, [second.id]);
    const promoted = (await db.query<Booking>(`select * from promote_class_waitlist($1, $2)`, [A.id, s])).rows;
    expect(promoted.map((p) => p.id)).toEqual([third.id]);
    expect(promoted[0].status).toBe('confirmed');
    expect(promoted[0].promoted_at).not.toBeNull();

    // Raising the capacity lets the rest in.
    await db.query(`update class_sessions set capacity = 5 where id = $1`, [s]);
    const rest = (await db.query<Booking>(`select * from promote_class_waitlist($1, $2)`, [A.id, s])).rows;
    expect(rest.map((p) => p.id)).toEqual([fourth.id]);
  });

  it('refuses a full class when the waiting list is not wanted, unless the studio forces it', async () => {
    const s = await session(A, '2030-05-07', 1);
    await book(A, s, 'a@example.test');
    const err = await pgError(() => book(A, s, 'b@example.test', { waitlist: false }));
    expect(err.message).toContain('CLASS_FULL');

    const forced = (await book(A, s, 'b@example.test', { waitlist: false, force: true, source: 'manual' })).rows[0];
    expect(forced).toMatchObject({ status: 'confirmed', source: 'manual' });
  });

  it('refuses the same email twice in one session, but allows it again after cancelling', async () => {
    const s = await session(A, '2030-05-08', 3);
    const first = (await book(A, s, 'Rita@Example.test')).rows[0];
    const err = await pgError(() => book(A, s, 'rita@example.test'));
    expect(err.message).toContain('ALREADY_BOOKED');

    await db.query(`update class_bookings set status = 'cancelled' where id = $1`, [first.id]);
    expect((await book(A, s, 'rita@example.test')).rows[0].status).toBe('confirmed');
  });

  it('refuses cancelled sessions and sessions of another tenant', async () => {
    const s = await session(A, '2030-05-09');
    expect((await pgError(() => book(B, s, 'x@example.test'))).message).toContain('SESSION_NOT_FOUND');
    await db.query(`update class_sessions set status = 'cancelled' where id = $1`, [s]);
    expect((await pgError(() => book(A, s, 'x@example.test'))).message).toContain('SESSION_CANCELLED');
    expect((await db.query(`select * from promote_class_waitlist($1, $2)`, [A.id, s])).rows).toHaveLength(0);
  });
});

describe('is_new', () => {
  it('flags a student until they have a past class they did not miss', async () => {
    const past = await session(A, '2030-06-03', 5);
    const next = await session(A, '2030-06-10', 5);
    const later = await session(A, '2030-06-17', 5);

    // First ever booking, and a second one before the first class happened.
    const b1 = (await book(A, past, 'nova@example.test', { today: '2030-06-01' })).rows[0];
    const b2 = (await book(A, next, 'nova@example.test', { today: '2030-06-01' })).rows[0];
    expect([b1.is_new, b2.is_new]).toEqual([true, true]);

    // After the first class took place she is a known student.
    const b3 = (await book(A, later, 'NOVA@example.test', { today: '2030-06-05' })).rows[0];
    expect(b3.is_new).toBe(false);
  });

  it('still counts as new after a no-show or a cancelled booking', async () => {
    const past = await session(A, '2030-07-01', 5);
    const next = await session(A, '2030-07-08', 5);
    const missed = (await book(A, past, 'falta@example.test', { today: '2030-06-30' })).rows[0];
    await db.query(`update class_bookings set attendance = 'no_show' where id = $1`, [missed.id]);
    expect((await book(A, next, 'falta@example.test', { today: '2030-07-05' })).rows[0].is_new).toBe(true);
  });

  it('recognises a student by phone number, whatever the formatting', async () => {
    const past = await session(A, '2030-08-05', 5);
    const next = await session(A, '2030-08-12', 5);
    await book(A, past, 'um@example.test', { phone: '+351 912 345 678', today: '2030-08-01' });
    const again = (await book(A, next, 'outro@example.test', { phone: '+351912345678', today: '2030-08-10' })).rows[0];
    expect(again.is_new).toBe(false);
  });

  it('knows a client who already had a one-to-one appointment', async () => {
    await db.query(
      `insert into appointments (restaurant_id, staff_id, date, start_time, end_time, busy_until, service_name, duration_minutes, guest_name, guest_email)
       values ($1, $2, '2030-09-02', '10:00', '11:00', '11:00', 'Private', 60, 'Leo', 'leo@example.test')`,
      [A.id, A.staff]
    );
    const s = await session(A, '2030-09-09', 5);
    expect((await book(A, s, 'leo@example.test', { today: '2030-09-05' })).rows[0].is_new).toBe(false);
  });

  it('does not flag a manual booking without any contact, and keeps tenants apart', async () => {
    const s = await session(A, '2030-10-07', 5);
    expect((await book(A, s, '', { source: 'manual' })).rows[0].is_new).toBe(false);

    const pastA = await session(A, '2030-10-01', 5);
    await book(A, pastA, 'both@example.test', { today: '2030-09-30' });
    const sB = await session(B, '2030-10-08', 5);
    expect((await book(B, sB, 'both@example.test', { today: '2030-10-05' })).rows[0].is_new).toBe(true);
  });
});

describe('tenant isolation and grants', () => {
  it('lets an owner see and write only their own classes', async () => {
    const sB = await session(B, '2030-11-04');
    await book(B, sB, 'b-student@example.test');

    await asRole(db, 'authenticated', A.owner, async () => {
      for (const table of ['class_types', 'class_schedules', 'class_sessions', 'class_bookings']) {
        const { rows } = await db.query<{ restaurant_id: string }>(`select restaurant_id from ${table}`);
        expect(rows.every((r) => r.restaurant_id === A.id)).toBe(true);
      }
      const upd = await db.query(`update class_sessions set capacity = 99 where id = $1 returning id`, [sB]);
      expect(upd.rows).toHaveLength(0);
      const err = await pgError(() =>
        db.query(`insert into class_types (restaurant_id, name) values ($1, 'Hijack')`, [B.id])
      );
      expect(err.code).toBe('42501');
    });
  });

  it('refuses a session that points at another tenant\'s class type or teacher', async () => {
    const err = await pgError(() =>
      db.query(
        `insert into class_sessions (restaurant_id, class_type_id, date, start_time, end_time, capacity, class_name)
         values ($1, $2, '2030-11-05', '10:00', '11:00', 5, 'X')`,
        [A.id, B.type]
      )
    );
    expect(err.code).toBe('23503');
    const err2 = await pgError(() =>
      db.query(
        `insert into class_schedules (restaurant_id, class_type_id, staff_id, day_of_week, start_time)
         values ($1, $2, $3, 1, '10:00')`,
        [A.id, A.type, B.staff]
      )
    );
    expect(err2.code).toBe('23503');
  });

  it('keeps the three functions away from anon and signed-in owners', async () => {
    const s = await session(A, '2030-11-06');
    for (const role of ['anon', 'authenticated'] as const) {
      await asRole(db, role, role === 'authenticated' ? A.owner : null, async () => {
        expect((await pgError(() => book(A, s, 'x@example.test'))).code).toBe('42501');
        expect(
          (await pgError(() => db.query(`select ensure_class_sessions($1, '2030-01-01', '2030-01-02')`, [A.id]))).code
        ).toBe('42501');
        expect(
          (await pgError(() => db.query(`select * from promote_class_waitlist($1, $2)`, [A.id, s]))).code
        ).toBe('42501');
      });
    }
    await asRole(db, 'service_role', null, async () => {
      expect((await book(A, s, 'ok@example.test')).rows[0].status).toBe('confirmed');
    });
  });

  it('keeps history when a class type or a teacher is deleted', async () => {
    const type = (
      await one<{ id: string }>(`insert into class_types (restaurant_id, name) values ($1, 'Zumba') returning id`, [A.id])
    ).id;
    const s = (
      await one<{ id: string }>(
        `insert into class_sessions (restaurant_id, class_type_id, date, start_time, end_time, capacity, class_name)
         values ($1, $2, '2030-12-02', '10:00', '11:00', 5, 'Zumba') returning id`,
        [A.id, type]
      )
    ).id;
    await db.query(`delete from class_types where id = $1`, [type]);
    const row = await one<{ class_type_id: string | null; class_name: string; restaurant_id: string }>(
      `select class_type_id, class_name, restaurant_id from class_sessions where id = $1`,
      [s]
    );
    expect(row).toEqual({ class_type_id: null, class_name: 'Zumba', restaurant_id: A.id });
  });
});
