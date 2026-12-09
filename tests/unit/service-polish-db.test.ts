// Database behaviour of migration 0009, proven against a real in-process
// Postgres with every migration applied (tests/helpers/pglite).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asRole, migratedDatabase, pgError } from '../helpers/pglite';

let db: PGlite;
const A = { id: '', owner: '' };
const B = { id: '', owner: '' };

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function seedTenant(target: { id: string; owner: string }, slug: string) {
  target.id = (await one<{ id: string }>(`insert into restaurants (name, slug) values ($1, $1) returning id`, [slug])).id;
  target.owner = (
    await one<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [`${slug}@example.test`])
  ).id;
  await db.query(`insert into owners (id, restaurant_id, email) values ($1, $2, $3)`, [
    target.owner,
    target.id,
    `${slug}@example.test`,
  ]);
}

const booking = (restaurantId: string) =>
  one<{ id: string }>(
    `insert into bookings (restaurant_id, guest_name, guest_phone, guest_email, party_size, date, time_slot)
     values ($1, 'Guest', '1', 'g@example.test', 2, '2026-12-09', '20:00') returning id`,
    [restaurantId]
  );

beforeAll(async () => {
  db = await migratedDatabase();
  await seedTenant(A, 'polish-a');
  await seedTenant(B, 'polish-b');
}, 60_000);

describe('bookings', () => {
  it('accepts the "left" service status and still refuses unknown ones', async () => {
    const { id } = await booking(A.id);
    await db.query(`update bookings set service_status = 'left' where id = $1`, [id]);
    expect((await one<{ service_status: string }>(`select service_status from bookings where id = $1`, [id])).service_status).toBe('left');
    const err = await pgError(() => db.query(`update bookings set service_status = 'paid' where id = $1`, [id]));
    expect(err.code).toBe('23514');
  });
  it('has no reconfirmation until the guest confirms', async () => {
    const { id } = await booking(A.id);
    expect((await one<{ reconfirmed_at: string | null }>(`select reconfirmed_at from bookings where id = $1`, [id])).reconfirmed_at).toBeNull();
  });
});

describe('restaurants.last_booking_minutes', () => {
  it('is empty by default and must be between 0 and 360', async () => {
    expect((await one<{ last_booking_minutes: number | null }>(`select last_booking_minutes from restaurants where id = $1`, [A.id])).last_booking_minutes).toBeNull();
    await db.query(`update restaurants set last_booking_minutes = 90 where id = $1`, [A.id]);
    const err = await pgError(() => db.query(`update restaurants set last_booking_minutes = 400 where id = $1`, [A.id]));
    expect(err.code).toBe('23514');
  });
});

describe('closures', () => {
  it('refuses an end date before the start date and an unknown service', async () => {
    const backwards = await pgError(() =>
      db.query(`insert into closures (restaurant_id, start_date, end_date) values ($1, '2026-12-25', '2026-12-24')`, [A.id])
    );
    expect(backwards.code).toBe('23514');
    const service = await pgError(() =>
      db.query(`insert into closures (restaurant_id, start_date, end_date, service) values ($1, '2026-12-25', '2026-12-25', 'brunch')`, [A.id])
    );
    expect(service.code).toBe('23514');
  });

  it('an owner manages their own closures and never sees or writes another tenant\'s', async () => {
    await db.query(`insert into closures (restaurant_id, start_date, end_date, note) values ($1, '2026-12-25', '2026-12-25', 'Natal B')`, [B.id]);

    await asRole(db, 'authenticated', A.owner, async () => {
      await db.query(`insert into closures (restaurant_id, start_date, end_date, service) values ($1, '2026-12-24', '2026-12-24', 'dinner')`, [A.id]);
      const mine = (await db.query<{ note: string | null }>(`select note from closures`)).rows;
      expect(mine).toHaveLength(1);

      const err = await pgError(() =>
        db.query(`insert into closures (restaurant_id, start_date, end_date) values ($1, '2026-12-31', '2026-12-31')`, [B.id])
      );
      expect(err.code).toBe('42501');
      const deleted = await db.query(`delete from closures where restaurant_id = $1`, [B.id]);
      expect(deleted.affectedRows).toBe(0);
    });

    expect((await db.query(`select 1 from closures where restaurant_id = $1`, [B.id])).rows).toHaveLength(1);
  });

  it('anon reads nothing', async () => {
    await asRole(db, 'anon', null, async () => {
      expect((await db.query(`select 1 from closures`)).rows).toHaveLength(0);
    });
  });

  it('goes away with the restaurant', async () => {
    const gone = { id: '', owner: '' };
    await seedTenant(gone, 'polish-gone');
    await db.query(`insert into closures (restaurant_id, start_date, end_date) values ($1, '2026-12-25', '2026-12-25')`, [gone.id]);
    await db.query(`delete from restaurants where id = $1`, [gone.id]);
    expect((await db.query(`select 1 from closures where restaurant_id = $1`, [gone.id])).rows).toHaveLength(0);
  });
});
