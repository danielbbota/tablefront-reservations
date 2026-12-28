// Online orders against the real STAGING project: migration 0014 under real
// RLS and the real public order route, from "what can I order and when" to
// the owner moving the order along.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Order } from '@/lib/orders';
import {
  OPEN_ALL_WEEK,
  adminClient,
  anonClient,
  createFixtureOwner,
  createFixtureRestaurant,
  getRequest,
  ownerClient,
  postJson,
  type Fixture,
  type OwnerFixture,
} from './helpers';

const sent: { to: string; subject: string }[] = [];
vi.mock('@/lib/email', () => ({
  appUrl: () => 'https://app.example.test',
  send: vi.fn(async (to: string, subject: string) => {
    sent.push({ to, subject });
  }),
}));

const { GET: config, POST: place } = await import('@/app/api/public/orders/route');

let admin: SupabaseClient;
let fx: Fixture;
let other: Fixture;
let owner: OwnerFixture;
let intruder: OwnerFixture;
let soup = '';
let noPrice = '';
let day = '';
let time = '';

const body = (extra: Record<string, unknown> = {}) => ({
  restaurant: fx.restaurant.id,
  type: 'pickup',
  date: day,
  time,
  name: 'Cliente Pedido',
  phone: '+351 910 111 222',
  email: `pedido-${fx.run}@example.test`,
  lang: 'pt',
  items: [{ id: soup, qty: 3 }],
  ...extra,
});

beforeAll(async () => {
  admin = adminClient();
  // Open around the clock, so there is always a time to ask for.
  const always = Object.fromEntries(
    Object.keys(OPEN_ALL_WEEK).map((d) => [d, { open: '00:00', close: '23:59', closed: false }])
  );
  fx = await createFixtureRestaurant({ language: 'pt', operating_hours: always } as never);
  other = await createFixtureRestaurant();
  owner = await createFixtureOwner(fx.restaurant.id, fx.run);
  intruder = await createFixtureOwner(other.restaurant.id, other.run);

  const { data: section, error } = await admin
    .from('menu_sections')
    .insert({ restaurant_id: fx.restaurant.id, name: 'Pratos' })
    .select('id')
    .single<{ id: string }>();
  if (error) throw new Error(error.message);
  const dish = async (name: string, price_cents: number | null) => {
    const { data, error: e } = await admin
      .from('menu_items')
      .insert({ restaurant_id: fx.restaurant.id, section_id: section.id, name, price_cents })
      .select('id')
      .single<{ id: string }>();
    if (e) throw new Error(e.message);
    return data.id;
  };
  soup = await dish('Sopa do dia', 450);
  noPrice = await dish('Peixe do dia', null);
});

afterAll(async () => {
  await owner?.cleanup?.();
  await intruder?.cleanup?.();
  await fx?.cleanup?.();
  await other?.cleanup?.();
});

describe('online orders on staging', () => {
  it('offers nothing until the owner switches orders on', async () => {
    const res = await config(getRequest('/api/public/orders', { restaurant: fx.restaurant.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ enabled: false, types: [], days: [] });

    const refused = await place(postJson('/api/public/orders', body({ date: '2030-01-01', time: '12:00' })));
    expect(refused.status).toBe(409);
    expect((await refused.json()).code).toBe('ORDER_TYPE_UNAVAILABLE');
  });

  it('the owner switches them on under RLS and the widget gets times and delivery rules', async () => {
    const asOwner = await ownerClient(owner);
    const { error } = await asOwner
      .from('restaurants')
      .update({ orders_enabled: true, orders_delivery: true, orders_delivery_fee_cents: 200, orders_delivery_min_cents: 1000 })
      .eq('id', fx.restaurant.id);
    expect(error).toBeNull();

    const res = await config(getRequest('/api/public/orders', { restaurant: fx.restaurant.slug, lang: 'pt' }));
    const data = await res.json();
    expect(data).toMatchObject({ enabled: true, types: ['pickup', 'delivery'], language: 'pt' });
    expect(data.delivery).toMatchObject({ feeCents: 200, minCents: 1000 });
    expect(res.headers.get('cache-control')).toBe('no-store');
    // Tomorrow, so the test never races the clock.
    const tomorrow = data.days.find((d: { today: boolean }) => !d.today);
    day = tomorrow.date;
    time = tomorrow.slots.pickup[10];
    expect(time).toMatch(/^\d{2}:\d{2}$/);
  });

  it('places a pick-up priced by the database and emails both sides', async () => {
    const res = await place(postJson('/api/public/orders', body()));
    expect(res.status).toBe(201);
    const { order } = await res.json();
    expect(order).toMatchObject({ number: 1, type: 'pickup', status: 'new', totalCents: 1350, date: day, time });

    const { data: row } = await admin.from('orders').select('*').eq('id', order.id).single<Order>();
    expect(row).toMatchObject({ subtotal_cents: 1350, delivery_fee_cents: 0, guest_lang: 'pt', source: 'widget' });
    expect(row?.customer_id).toBeTruthy();
    expect(sent.map((m) => m.to).sort()).toEqual([`pedido-${fx.run}@example.test`, owner.email].sort());
    expect(sent.every((m) => m.subject.includes('#1'))).toBe(true);
  });

  it('refuses a time that is not offered, a dish without a price and a delivery under the minimum', async () => {
    const badTime = await place(postJson('/api/public/orders', body({ time: '12:07' })));
    expect([badTime.status, (await badTime.json()).code]).toEqual([409, 'ORDER_TIME_UNAVAILABLE']);

    const badDish = await place(postJson('/api/public/orders', body({ items: [{ id: noPrice, qty: 1 }] })));
    expect([badDish.status, (await badDish.json()).code]).toEqual([409, 'ORDER_ITEM_UNAVAILABLE']);

    const small = await place(
      postJson('/api/public/orders', body({ type: 'delivery', address: 'Rua 1', items: [{ id: soup, qty: 1 }] }))
    );
    expect([small.status, (await small.json()).code]).toEqual([409, 'ORDER_BELOW_MINIMUM']);

    const noAddress = await place(postJson('/api/public/orders', body({ type: 'delivery' })));
    expect(noAddress.status).toBe(400);
  });

  it('adds the fee to a delivery', async () => {
    const res = await place(postJson('/api/public/orders', body({ type: 'delivery', address: 'Rua do Sol 4' })));
    expect(res.status).toBe(201);
    expect((await res.json()).order).toMatchObject({ number: 2, type: 'delivery', totalCents: 1550 });
  });

  it('only the owner of the restaurant sees and moves its orders', async () => {
    const asOwner = await ownerClient(owner);
    const { data: mine } = await asOwner.from('orders').select('id, status').order('number');
    expect(mine).toHaveLength(2);
    const { data: lines } = await asOwner.from('order_items').select('name, quantity');
    expect(lines).toEqual([
      { name: 'Sopa do dia', quantity: 3 },
      { name: 'Sopa do dia', quantity: 3 },
    ]);
    const { data: moved } = await asOwner.from('orders').update({ status: 'accepted' }).eq('id', mine![0].id).select('status');
    expect(moved).toEqual([{ status: 'accepted' }]);

    const asIntruder = await ownerClient(intruder);
    expect((await asIntruder.from('orders').select('id')).data).toEqual([]);
    expect((await asIntruder.from('order_items').select('id')).data).toEqual([]);
    const { data: touched } = await asIntruder.from('orders').update({ status: 'cancelled' }).eq('id', mine![0].id).select('id');
    expect(touched).toEqual([]);

    const anon = anonClient();
    expect((await anon.from('orders').select('id')).data ?? []).toEqual([]);
    const rpc = await anon.rpc('create_widget_order', {
      p_restaurant_id: fx.restaurant.id, p_type: 'pickup', p_date: day, p_time_slot: time, p_guest_name: 'x',
      p_guest_phone: '1', p_guest_email: 'x@example.test', p_guest_lang: 'pt', p_address: null, p_notes: null,
      p_items: [{ id: soup, qty: 1 }],
    });
    expect(rpc.error).not.toBeNull();
  });
});
