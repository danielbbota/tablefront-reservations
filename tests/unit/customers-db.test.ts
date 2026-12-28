// Database behaviour of migration 0012 (customer base), proven against a real
// in-process Postgres with every migration applied (tests/helpers/pglite).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asRole, migratedDatabase, pgError } from '../helpers/pglite';

let db: PGlite;
const A = { id: '', owner: '' };
const B = { id: '', owner: '' };

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const all = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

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

type Guest = { name?: string; email?: string; phone?: string; date?: string; source?: string };

const booking = (restaurantId: string, g: Guest = {}) =>
  one<{ id: string; customer_id: string | null }>(
    `insert into bookings (restaurant_id, guest_name, guest_phone, guest_email, party_size, date, time_slot, source)
     values ($1, $2, $3, $4, 2, $5, '20:00', $6) returning id, customer_id`,
    [restaurantId, g.name ?? 'Guest', g.phone ?? '', g.email ?? '', g.date ?? '2026-01-10', g.source ?? 'widget']
  );

const customer = (id: string | null) =>
  one<{ id: string; name: string; email: string; phone: string; block_level: string }>(
    `select * from customers where id = $1`,
    [id]
  );

beforeAll(async () => {
  db = await migratedDatabase();
  await seedTenant(A, 'cust-a');
  await seedTenant(B, 'cust-b');
}, 60_000);

describe('recognising a customer', () => {
  it('creates one customer and reuses it for the same email, whatever the case', async () => {
    const first = await booking(A.id, { name: 'Maria Costa', email: 'Maria@Example.test', phone: '912 345 678' });
    const second = await booking(A.id, { name: 'M. Costa', email: ' maria@example.test ', phone: '' });
    expect(first.customer_id).toBeTruthy();
    expect(second.customer_id).toBe(first.customer_id);
    const c = await customer(first.customer_id);
    expect(c.name).toBe('Maria Costa');
    expect(c.email).toBe('maria@example.test');
  });

  it('recognises the same phone with and without the country code', async () => {
    const local = await booking(A.id, { name: 'Rui', phone: '961 111 222' });
    const intl = await booking(A.id, { name: 'Rui', phone: '+351 961111222', email: 'rui@example.test' });
    expect(intl.customer_id).toBe(local.customer_id);
    // The email the customer did not have yet is filled in.
    expect((await customer(local.customer_id)).email).toBe('rui@example.test');
  });

  it('gives a walk-in (no email, no phone) no customer', async () => {
    expect((await booking(A.id, { name: 'Walk-in', phone: '-', source: 'manual' })).customer_id).toBeNull();
  });

  it('keeps customers of two businesses apart', async () => {
    const a = await booking(A.id, { email: 'shared@example.test' });
    const b = await booking(B.id, { email: 'shared@example.test' });
    expect(a.customer_id).not.toBe(b.customer_id);
  });

  it('links appointments and stays to the same customer as table bookings', async () => {
    const b = await booking(A.id, { email: 'multi@example.test' });
    const staff = await one<{ id: string }>(`insert into staff (restaurant_id, name) values ($1, 'Ana') returning id`, [A.id]);
    const appt = await one<{ customer_id: string }>(
      `insert into appointments (restaurant_id, staff_id, date, start_time, end_time, busy_until, service_name, duration_minutes, guest_name, guest_email)
       values ($1, $2, '2026-01-12', '10:00', '10:30', '10:30', 'Corte', 30, 'Multi', 'multi@example.test') returning customer_id`,
      [A.id, staff.id]
    );
    const unit = await one<{ id: string }>(`insert into stay_units (restaurant_id, name) values ($1, 'Quarto 1') returning id`, [A.id]);
    const stay = await one<{ customer_id: string }>(
      `insert into stay_reservations (restaurant_id, unit_id, check_in, check_out, guest_name, guest_email)
       values ($1, $2, '2026-02-01', '2026-02-03', 'Multi', 'MULTI@example.test') returning customer_id`,
      [A.id, unit.id]
    );
    expect(appt.customer_id).toBe(b.customer_id);
    expect(stay.customer_id).toBe(b.customer_id);
    const kinds = await all<{ kind: string }>(`select kind from customer_reservations where customer_id = $1 order by kind`, [b.customer_id]);
    expect(kinds.map((k) => k.kind)).toEqual(['appointment', 'booking', 'stay']);
  });

  it('moves a booking to another customer when its contact is edited', async () => {
    const b = await booking(A.id, { email: 'old@example.test' });
    const moved = await one<{ customer_id: string }>(
      `update bookings set guest_email = 'new@example.test' where id = $1 returning customer_id`,
      [b.id]
    );
    expect(moved.customer_id).not.toBe(b.customer_id);
    expect((await customer(moved.customer_id)).email).toBe('new@example.test');
  });
});

describe('customer_stats', () => {
  it('counts visits, no-shows, cancellations and upcoming reservations', async () => {
    const email = 'stats@example.test';
    const { customer_id } = await booking(A.id, { email, date: '2025-01-05' });
    await booking(A.id, { email, date: '2025-02-05' });
    const noShow = await booking(A.id, { email, date: '2025-03-05' });
    await db.query(`update bookings set service_status = 'no_show' where id = $1`, [noShow.id]);
    const cancelled = await booking(A.id, { email, date: '2025-04-05' });
    await db.query(`update bookings set status = 'cancelled' where id = $1`, [cancelled.id]);
    await booking(A.id, { email, date: '2099-01-01' });

    const s = await one<Record<string, unknown>>(`select * from customer_stats where customer_id = $1`, [customer_id]);
    expect(s).toMatchObject({ visits: 2, no_shows: 1, cancellations: 1, upcoming: 1 });
    expect(String(s.last_visit)).toContain('2025');
  });
});

describe('blocking', () => {
  it('refuses an online booking from a blocked email or a blocked phone, and allows a manual one', async () => {
    const { customer_id } = await booking(A.id, { email: 'bad@example.test', phone: '+351 933 000 111' });
    await db.query(`update customers set block_level = 'blocked' where id = $1`, [customer_id]);

    const byEmail = await pgError(() => booking(A.id, { email: 'BAD@example.test', phone: '900000000' }));
    expect(byEmail.message).toContain('CUSTOMER_BLOCKED');
    const byPhone = await pgError(() => booking(A.id, { email: 'other@example.test', phone: '933000111' }));
    expect(byPhone.message).toContain('CUSTOMER_BLOCKED');

    const manual = await booking(A.id, { email: 'bad@example.test', source: 'manual' });
    expect(manual.customer_id).toBe(customer_id);
  });

  it('a warning does not stop the booking, and a block in one business means nothing in another', async () => {
    const { customer_id } = await booking(A.id, { email: 'warn@example.test' });
    await db.query(`update customers set block_level = 'warn' where id = $1`, [customer_id]);
    expect((await booking(A.id, { email: 'warn@example.test' })).customer_id).toBe(customer_id);
    expect((await booking(B.id, { email: 'bad@example.test' })).customer_id).toBeTruthy();
  });

  it('refuses an unknown block level', async () => {
    const { customer_id } = await booking(A.id, { email: 'level@example.test' });
    const err = await pgError(() => db.query(`update customers set block_level = 'banned' where id = $1`, [customer_id]));
    expect(err.code).toBe('23514');
  });
});

describe('tenant isolation', () => {
  it('an owner sees and edits only their own customers, stats and history', async () => {
    const mine = await booking(A.id, { email: 'rls-a@example.test' });
    const theirs = await booking(B.id, { email: 'rls-b@example.test' });

    await asRole(db, 'authenticated', A.owner, async () => {
      const visible = await all<{ restaurant_id: string }>(`select restaurant_id from customers`);
      expect(visible.length).toBeGreaterThan(0);
      expect(visible.every((c) => c.restaurant_id === A.id)).toBe(true);
      expect((await all(`select 1 from customer_stats where restaurant_id = $1`, [B.id]))).toHaveLength(0);
      expect((await all(`select 1 from customer_reservations where restaurant_id = $1`, [B.id]))).toHaveLength(0);

      const updated = await db.query(`update customers set vip = true where id = $1`, [theirs.customer_id]);
      expect(updated.affectedRows).toBe(0);
      const erase = await pgError(() => db.query(`select erase_customer($1)`, [theirs.customer_id]));
      expect(erase.message).toContain('CUSTOMER_NOT_FOUND');

      // Booking by hand as the owner still links the customer.
      const again = await booking(A.id, { email: 'rls-a@example.test', source: 'manual' });
      expect(again.customer_id).toBe(mine.customer_id);

      const direct = await pgError(() => db.query(`select customer_for($1, 'x', 'x@example.test', '')`, [B.id]));
      expect(direct.code).toBe('42501');
    });

    expect((await customer(theirs.customer_id)).id).toBe(theirs.customer_id);
  });

  it('anon reads nothing', async () => {
    await asRole(db, 'anon', null, async () => {
      expect(await all(`select 1 from customers`)).toHaveLength(0);
      expect((await pgError(() => db.query(`select 1 from customer_stats`))).code).toBe('42501');
    });
  });
});

describe('erase_customer', () => {
  it('refuses while the customer has an upcoming reservation', async () => {
    const { customer_id } = await booking(A.id, { email: 'future@example.test', date: '2099-06-01' });
    const err = await pgError(() => db.query(`select erase_customer($1)`, [customer_id]));
    expect(err.message).toContain('CUSTOMER_HAS_UPCOMING');
  });

  it('removes the customer and strips the name and contact from past reservations', async () => {
    const b = await booking(A.id, { name: 'Apagar', email: 'erase@example.test', phone: '911222333', date: '2025-05-05' });
    await asRole(db, 'authenticated', A.owner, async () => {
      await db.query(`select erase_customer($1)`, [b.customer_id]);
    });
    expect(await all(`select 1 from customers where id = $1`, [b.customer_id])).toHaveLength(0);
    const row = await one<Record<string, unknown>>(`select guest_name, guest_email, guest_phone, customer_id from bookings where id = $1`, [b.id]);
    expect(row).toEqual({ guest_name: '—', guest_email: '', guest_phone: '', customer_id: null });
  });
});

describe('changing a customer\'s contact (migration 0013)', () => {
  it('carries the new contact to upcoming reservations and leaves past ones alone', async () => {
    const past = await booking(A.id, { email: 'move@example.test', phone: '914000001', date: '2025-06-01' });
    const future = await booking(A.id, { email: 'move@example.test', phone: '914000001', date: '2099-06-01' });
    await asRole(db, 'authenticated', A.owner, async () => {
      await db.query(`select update_customer_contact($1, $2, $3)`, [past.customer_id, ' Moved@Example.test ', '+351 914 000 002']);
    });
    const c = await customer(past.customer_id);
    expect(c.email).toBe('moved@example.test');
    expect(c.phone).toBe('+351 914 000 002');
    const rows = await all<{ id: string; guest_email: string; customer_id: string }>(
      `select id, guest_email, customer_id from bookings where id = any($1::uuid[])`,
      [[past.id, future.id]]
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(future.id)).toMatchObject({ guest_email: 'moved@example.test', customer_id: past.customer_id });
    expect(byId.get(past.id)).toMatchObject({ guest_email: 'move@example.test', customer_id: past.customer_id });

    // The next online booking with the new email is the same customer.
    expect((await booking(A.id, { email: 'moved@example.test' })).customer_id).toBe(past.customer_id);
    // Saving the past booking again (same old contact) does not move it away.
    const resaved = await one<{ customer_id: string }>(
      `update bookings set guest_email = guest_email, guest_phone = guest_phone, notes = 'x' where id = $1 returning customer_id`,
      [past.id]
    );
    expect(resaved.customer_id).toBe(past.customer_id);
  });

  it('refuses a contact another customer already has, an invalid one and an empty one', async () => {
    const a = await booking(A.id, { email: 'taken-a@example.test' });
    await booking(A.id, { email: 'taken-b@example.test', phone: '915000009' });
    const taken = await pgError(() => db.query(`select update_customer_contact($1, 'taken-b@example.test', '')`, [a.customer_id]));
    expect(taken.message).toContain('CUSTOMER_CONTACT_TAKEN');
    const takenPhone = await pgError(() => db.query(`select update_customer_contact($1, 'taken-a@example.test', '+351 915 000 009')`, [a.customer_id]));
    expect(takenPhone.message).toContain('CUSTOMER_CONTACT_TAKEN');
    const invalid = await pgError(() => db.query(`select update_customer_contact($1, 'not-an-email', '')`, [a.customer_id]));
    expect(invalid.message).toContain('CUSTOMER_CONTACT_INVALID');
    const empty = await pgError(() => db.query(`select update_customer_contact($1, '', '')`, [a.customer_id]));
    expect(empty.message).toContain('CUSTOMER_CONTACT_REQUIRED');
  });

  it('cannot touch another business\'s customer', async () => {
    const theirs = await booking(B.id, { email: 'contact-b@example.test' });
    await asRole(db, 'authenticated', A.owner, async () => {
      const err = await pgError(() => db.query(`select update_customer_contact($1, 'hijack@example.test', '')`, [theirs.customer_id]));
      expect(err.message).toContain('CUSTOMER_NOT_FOUND');
    });
    expect((await customer(theirs.customer_id)).email).toBe('contact-b@example.test');
  });
});
