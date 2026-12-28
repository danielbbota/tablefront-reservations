// Database behaviour of migration 0014 (online orders), proven against a real
// in-process Postgres with every migration applied (tests/helpers/pglite).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asRole, migratedDatabase, pgError } from '../helpers/pglite';

let db: PGlite;

type Tenant = { id: string; owner: string; soup: string; fish: string; market: string; soldOut: string; hidden: string };
const blank = (): Tenant => ({ id: '', owner: '', soup: '', fish: '', market: '', soldOut: '', hidden: '' });
const A = blank();
const B = blank();

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function seedTenant(t: Tenant, slug: string) {
  t.id = (
    await one<{ id: string }>(
      `insert into restaurants (name, slug, orders_enabled, orders_delivery, orders_delivery_fee_cents, orders_delivery_min_cents)
       values ($1, $1, true, true, 250, 1500) returning id`,
      [slug]
    )
  ).id;
  t.owner = (await one<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [`${slug}@example.test`])).id;
  await db.query(`insert into owners (id, restaurant_id, email) values ($1, $2, $3)`, [t.owner, t.id, `${slug}@example.test`]);
  const section = (
    await one<{ id: string }>(`insert into menu_sections (restaurant_id, name) values ($1, 'Pratos') returning id`, [t.id])
  ).id;
  const off = (
    await one<{ id: string }>(
      `insert into menu_sections (restaurant_id, name, active) values ($1, 'Escondida', false) returning id`,
      [t.id]
    )
  ).id;
  const item = async (sec: string, name: string, price: number | null, available = true) =>
    (
      await one<{ id: string }>(
        `insert into menu_items (restaurant_id, section_id, name, price_cents, available) values ($1,$2,$3,$4,$5) returning id`,
        [t.id, sec, name, price, available]
      )
    ).id;
  t.soup = await item(section, 'Sopa', 350);
  t.fish = await item(section, 'Peixe grelhado', 1400);
  t.market = await item(section, 'Marisco do dia', null);
  t.soldOut = await item(section, 'Esgotado', 900, false);
  t.hidden = await item(off, 'Fora da carta', 500);
}

type OrderRow = {
  id: string;
  number: number;
  type: string;
  status: string;
  subtotal_cents: number;
  delivery_fee_cents: number;
  total_cents: number;
  address: string | null;
  customer_id: string | null;
  guest_email: string;
};

const place = (
  t: Tenant,
  items: { id: string; qty: unknown }[],
  o: { type?: string; address?: string | null; email?: string; phone?: string; name?: string } = {}
) =>
  one<OrderRow>(
    `select * from create_widget_order($1, $2, '2030-01-10', '19:30', $3, $4, $5, 'pt', $6, 'Sem cebola', $7::jsonb)`,
    [
      t.id,
      o.type ?? 'pickup',
      o.name ?? 'Ana Lopes',
      o.phone ?? '912 000 111',
      o.email ?? 'ana@example.test',
      o.address ?? null,
      JSON.stringify(items),
    ]
  );

beforeAll(async () => {
  db = await migratedDatabase();
  await seedTenant(A, 'orders-a');
  await seedTenant(B, 'orders-b');
}, 60_000);

describe('placing an order', () => {
  it('prices a pick-up from the menu, numbers it and freezes the dishes', async () => {
    const order = await place(A, [
      { id: A.soup, qty: 2 },
      { id: A.fish, qty: 1 },
    ]);
    expect(order).toMatchObject({
      number: 1,
      type: 'pickup',
      status: 'new',
      subtotal_cents: 2100,
      delivery_fee_cents: 0,
      total_cents: 2100,
      address: null,
      guest_email: 'ana@example.test',
    });
    const lines = (
      await db.query(`select name, price_cents, quantity from order_items where order_id = $1 order by sort`, [order.id])
    ).rows;
    expect(lines).toEqual([
      { name: 'Sopa', price_cents: 350, quantity: 2 },
      { name: 'Peixe grelhado', price_cents: 1400, quantity: 1 },
    ]);

    // A later change to the menu does not rewrite what was ordered.
    await db.query(`update menu_items set price_cents = 9999, name = 'Outro' where id = $1`, [A.soup]);
    await db.query(`delete from menu_items where id = $1`, [A.fish]);
    const after = (
      await db.query(`select name, price_cents, menu_item_id from order_items where order_id = $1 order by sort`, [order.id])
    ).rows as { name: string; price_cents: number; menu_item_id: string | null }[];
    expect(after.map((l) => [l.name, l.price_cents])).toEqual([
      ['Sopa', 350],
      ['Peixe grelhado', 1400],
    ]);
    expect(after[1].menu_item_id).toBeNull();
    await db.query(`update menu_items set price_cents = 350, name = 'Sopa' where id = $1`, [A.soup]);
  });

  it('numbers each restaurant on its own', async () => {
    const second = await place(A, [{ id: A.soup, qty: 1 }]);
    const other = await place(B, [{ id: B.soup, qty: 1 }]);
    expect(second.number).toBe(2);
    expect(other.number).toBe(1);
  });

  it('adds the delivery fee and keeps the address', async () => {
    const order = await place(A, [{ id: A.soup, qty: 5 }], { type: 'delivery', address: ' Rua do Sol 4, Lagos ' });
    expect(order).toMatchObject({ subtotal_cents: 1750, delivery_fee_cents: 250, total_cents: 2000, address: 'Rua do Sol 4, Lagos' });
  });

  it('links the order to the same customer as a booking with that email', async () => {
    const booking = await one<{ customer_id: string }>(
      `insert into bookings (restaurant_id, date, time_slot, party_size, guest_name, guest_phone, guest_email)
       values ($1, '2030-02-01', '20:00', 2, 'Rita', '', 'rita@example.test') returning customer_id`,
      [A.id]
    );
    const order = await place(A, [{ id: A.soup, qty: 1 }], { email: 'RITA@example.test', phone: '', name: 'Rita' });
    expect(order.customer_id).toBe(booking.customer_id);
  });
});

describe('what an order is refused for', () => {
  const refused = async (run: () => Promise<unknown>) => (await pgError(run)).message;

  it('a delivery without an address or under the minimum', async () => {
    expect(await refused(() => place(A, [{ id: A.soup, qty: 5 }], { type: 'delivery', address: '  ' }))).toContain(
      'ORDER_ADDRESS_REQUIRED'
    );
    expect(await refused(() => place(A, [{ id: A.soup, qty: 1 }], { type: 'delivery', address: 'Rua 1' }))).toContain(
      'ORDER_BELOW_MINIMUM'
    );
  });

  it('dishes that are sold out, hidden, without a price or from another restaurant', async () => {
    for (const id of [A.soldOut, A.hidden, A.market, B.soup]) {
      expect(await refused(() => place(A, [{ id, qty: 1 }]))).toContain('ORDER_ITEM_UNAVAILABLE');
    }
  });

  it('an empty basket, a silly quantity or the same dish twice', async () => {
    expect(await refused(() => place(A, []))).toContain('ORDER_EMPTY');
    expect(await refused(() => place(A, [{ id: A.soup, qty: 0 }]))).toContain('ORDER_ITEMS_INVALID');
    expect(await refused(() => place(A, [{ id: A.soup, qty: 100 }]))).toContain('ORDER_ITEMS_INVALID');
    expect(await refused(() => place(A, [{ id: 'nope', qty: 1 }]))).toContain('ORDER_ITEMS_INVALID');
    expect(
      await refused(() =>
        place(A, [
          { id: A.soup, qty: 1 },
          { id: A.soup, qty: 2 },
        ])
      )
    ).toContain('ORDER_ITEMS_INVALID');
  });

  it('a way of ordering the restaurant has switched off, or orders switched off', async () => {
    await db.query(`update restaurants set orders_delivery = false where id = $1`, [B.id]);
    expect(await refused(() => place(B, [{ id: B.soup, qty: 9 }], { type: 'delivery', address: 'Rua 1' }))).toContain(
      'ORDER_TYPE_UNAVAILABLE'
    );
    await db.query(`update restaurants set orders_enabled = false where id = $1`, [B.id]);
    expect(await refused(() => place(B, [{ id: B.soup, qty: 1 }]))).toContain('ORDERS_CLOSED');
    await db.query(`update restaurants set orders_enabled = true where id = $1`, [B.id]);
  });

  it('a blocked customer', async () => {
    const first = await place(A, [{ id: A.soup, qty: 1 }], { email: 'bad@example.test', phone: '' });
    await db.query(`update customers set block_level = 'blocked' where id = $1`, [first.customer_id]);
    expect(await refused(() => place(A, [{ id: A.soup, qty: 1 }], { email: 'bad@example.test', phone: '' }))).toContain(
      'CUSTOMER_BLOCKED'
    );
  });
});

describe('who can touch orders', () => {
  it('the public cannot call the function or read orders', async () => {
    for (const role of ['anon', 'authenticated'] as const) {
      const err = await pgError(() =>
        asRole(db, role, role === 'anon' ? null : A.owner, () => place(A, [{ id: A.soup, qty: 1 }]))
      );
      expect(err.message).toMatch(/permission denied/);
    }
    const seen = await asRole(db, 'anon', null, async () => (await db.query(`select id from orders`)).rows);
    expect(seen).toEqual([]);
  });

  it('an owner sees and updates only their own orders, and cannot rewrite the dishes', async () => {
    const mine = await asRole(db, 'authenticated', A.owner, async () =>
      (await db.query<{ restaurant_id: string }>(`select restaurant_id from orders`)).rows
    );
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((o) => o.restaurant_id === A.id)).toBe(true);

    const theirs = await one<{ id: string }>(`select id from orders where restaurant_id = $1 limit 1`, [B.id]);
    const touched = await asRole(db, 'authenticated', A.owner, async () =>
      (await db.query(`update orders set status = 'cancelled' where id = $1 returning id`, [theirs.id])).rows
    );
    expect(touched).toEqual([]);

    const own = await one<{ id: string }>(`select id from orders where restaurant_id = $1 limit 1`, [A.id]);
    const moved = await asRole(db, 'authenticated', A.owner, async () =>
      (await db.query(`update orders set status = 'accepted' where id = $1 returning status`, [own.id])).rows
    );
    expect(moved).toEqual([{ status: 'accepted' }]);

    const lines = await asRole(db, 'authenticated', A.owner, async () =>
      (await db.query(`update order_items set price_cents = 1 where order_id = $1 returning id`, [own.id])).rows
    );
    expect(lines).toEqual([]);
  });
});

describe('erasing a customer', () => {
  it('waits for open orders, then blanks name, contact and address', async () => {
    const order = await place(A, [{ id: A.soup, qty: 5 }], {
      type: 'delivery',
      address: 'Rua da Praia 9',
      email: 'gone@example.test',
      phone: '',
      name: 'Para Apagar',
    });
    const blocked = await pgError(() => db.query(`select erase_customer($1)`, [order.customer_id]));
    expect(blocked.message).toContain('CUSTOMER_HAS_UPCOMING');

    await db.query(`update orders set status = 'completed' where id = $1`, [order.id]);
    await db.query(`select erase_customer($1)`, [order.customer_id]);
    expect(
      await one(`select guest_name, guest_email, guest_phone, address, notes, customer_id, total_cents from orders where id = $1`, [
        order.id,
      ])
    ).toEqual({ guest_name: '—', guest_email: '', guest_phone: '', address: '—', notes: null, customer_id: null, total_cents: 2000 });
  });
});
