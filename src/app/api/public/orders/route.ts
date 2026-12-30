import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { nowInTimezone, realClosures } from '@/lib/availability';
import { CORS_HEADERS, corsJson, corsPreflight } from '@/lib/cors';
import { contactUsResponse, isCustomerBlocked } from '@/lib/customers';
import { asLang, LOCALE } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import {
  ORDER_HORIZON_DAYS,
  addDays,
  orderErrorOf,
  orderSettingsOf,
  orderSlots,
  orderTypes,
  type Order,
  type OrderItem,
  type OrderType,
} from '@/lib/orders';
import { sendOrderReceived, sendOrderToOwner } from '@/lib/orders-email';
import { businessTypeOf, currencyOf, type Closure, type Restaurant } from '@/lib/types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LANGS = ['en', 'pt', 'de', 'fr'];

export async function OPTIONS() {
  return corsPreflight();
}

async function findRestaurant(key: string) {
  const byId = UUID_RE.test(key);
  if (!byId && !SLUG_RE.test(key)) return null;
  const supabase = createAdminClient();
  const { data } = await supabase
    .from('restaurants')
    .select('*')
    .eq(byId ? 'id' : 'slug', key)
    .maybeSingle<Restaurant>();
  if (!data || businessTypeOf(data) !== 'restaurant') return null;
  return { supabase, restaurant: data };
}

async function closuresFor(supabase: ReturnType<typeof createAdminClient>, restaurantId: string, from: string, to: string) {
  const { data } = await supabase
    .from('closures')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .lte('start_date', to)
    .gte('end_date', from)
    .returns<Closure[]>();
  // A stop on online table bookings does not close the kitchen.
  return realClosures(data ?? []);
}

/**
 * GET /api/public/orders?restaurant=<id or slug>&lang=<en|pt|de|fr>
 *
 * What the order widget needs besides the menu: whether the restaurant takes
 * orders, pick-up and/or delivery, the delivery fee and minimum, and the
 * times that can be asked for on each of the next days. Never cached: the
 * times move with the clock.
 */
export async function GET(req: NextRequest) {
  const found = await findRestaurant((req.nextUrl.searchParams.get('restaurant') ?? '').trim());
  if (!found) return corsJson({ error: 'Restaurant not found' }, 404);
  const { supabase, restaurant } = found;

  const requested = req.nextUrl.searchParams.get('lang');
  const lang = requested && LANGS.includes(requested) ? asLang(requested) : asLang(restaurant.language);
  const currency = currencyOf(restaurant);
  const settings = orderSettingsOf(restaurant);
  const types = orderTypes(settings);
  const now = nowInTimezone(restaurant.timezone);
  const last = addDays(now.date, ORDER_HORIZON_DAYS);
  const closures = types.length ? await closuresFor(supabase, restaurant.id, now.date, last) : [];

  const days = [];
  for (let i = 0; types.length && i <= ORDER_HORIZON_DAYS; i++) {
    const date = addDays(now.date, i);
    const [y, m, d] = date.split('-').map(Number);
    const slots = Object.fromEntries(
      types.map((type) => [type, orderSlots(restaurant, settings, type, date, now, closures)])
    ) as Partial<Record<OrderType, string[]>>;
    if (!types.some((type) => slots[type]?.length)) continue;
    days.push({
      date,
      today: i === 0,
      label: new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }),
      slots,
    });
  }

  return NextResponse.json(
    {
      restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
      language: lang,
      currency,
      locale: LOCALE[lang],
      enabled: types.length > 0,
      types,
      delivery: {
        feeCents: settings.deliveryFeeCents,
        fee: formatMoney(settings.deliveryFeeCents, currency, lang),
        minCents: settings.deliveryMinCents,
        min: formatMoney(settings.deliveryMinCents, currency, lang),
        area: settings.deliveryArea,
      },
      days,
    },
    { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
  );
}

/**
 * POST /api/public/orders
 * Body: { restaurant, type, date, time, name, phone, email, address?, notes?, lang?, items: [{ id, qty }] }
 *
 * Creates the order. Prices and totals are worked out in the database from
 * the menu; whatever the browser says about money is ignored.
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return corsJson({ error: 'Invalid JSON body' }, 400);
  }

  const type = String(body.type ?? '');
  const date = String(body.date ?? '');
  const time = String(body.time ?? '');
  const name = String(body.name ?? '').trim();
  const phone = String(body.phone ?? '').trim();
  const email = String(body.email ?? '').trim();
  const address = String(body.address ?? '').trim();
  const notes = String(body.notes ?? '').trim().slice(0, 1000);
  const items = Array.isArray(body.items) ? body.items : [];

  if (type !== 'pickup' && type !== 'delivery') return corsJson({ error: 'Invalid order type' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return corsJson({ error: 'Invalid date' }, 400);
  if (!/^\d{2}:\d{2}$/.test(time)) return corsJson({ error: 'Invalid time' }, 400);
  if (!name || name.length > 120) return corsJson({ error: 'Name is required' }, 400);
  if (!phone || phone.length > 40) return corsJson({ error: 'Phone is required' }, 400);
  if (!EMAIL_RE.test(email) || email.length > 200) return corsJson({ error: 'A valid email is required' }, 400);
  if (address.length > 300) return corsJson({ error: 'Address is too long' }, 400);
  if (type === 'delivery' && !address) return corsJson({ error: 'Address is required', code: 'ORDER_ADDRESS_REQUIRED' }, 400);
  if (items.length === 0 || items.length > 60) return corsJson({ error: 'The order is empty', code: 'ORDER_EMPTY' }, 400);
  const lines = items.map((raw) => {
    const line = (raw ?? {}) as Record<string, unknown>;
    return { id: String(line.id ?? ''), qty: Number(line.qty) };
  });
  if (lines.some((l) => !UUID_RE.test(l.id) || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 99))
    return corsJson({ error: 'Invalid items', code: 'ORDER_ITEMS_INVALID' }, 400);

  const found = await findRestaurant(String(body.restaurant ?? '').trim());
  if (!found) return corsJson({ error: 'Restaurant not found' }, 404);
  const { supabase, restaurant } = found;
  const lang = LANGS.includes(String(body.lang)) ? String(body.lang) : restaurant.language ?? 'en';

  const settings = orderSettingsOf(restaurant);
  if (!orderTypes(settings).includes(type))
    return corsJson({ error: 'This way of ordering is not available', code: 'ORDER_TYPE_UNAVAILABLE' }, 409);

  // The time must be one the widget could have offered right now.
  const now = nowInTimezone(restaurant.timezone);
  const closures = await closuresFor(supabase, restaurant.id, date, date);
  if (!orderSlots(restaurant, settings, type, date, now, closures).includes(time))
    return corsJson({ error: 'That time is no longer available', code: 'ORDER_TIME_UNAVAILABLE' }, 409);

  const { data: order, error } = await supabase
    .rpc('create_widget_order', {
      p_restaurant_id: restaurant.id,
      p_type: type,
      p_date: date,
      p_time_slot: time,
      p_guest_name: name,
      p_guest_phone: phone,
      p_guest_email: email,
      p_guest_lang: lang,
      p_address: type === 'delivery' ? address : null,
      p_notes: notes || null,
      p_items: lines,
    })
    .single<Order>();

  if (error || !order) {
    if (isCustomerBlocked(error)) return contactUsResponse(lang);
    const code = orderErrorOf(error);
    if (code) return corsJson({ error: 'The order could not be placed', code }, 409);
    console.error('[orders] create failed:', error);
    return corsJson({ error: 'Could not place the order. Please try again.' }, 500);
  }

  const [{ data: orderItems }, { data: owner }] = await Promise.all([
    supabase.from('order_items').select('*').eq('order_id', order.id).order('sort').returns<OrderItem[]>(),
    supabase.from('owners').select('email').eq('restaurant_id', restaurant.id).limit(1).maybeSingle<{ email: string }>(),
  ]);

  // Emails swallow their own errors; awaited because serverless kills stray promises.
  await Promise.allSettled([
    sendOrderReceived(restaurant, order, orderItems ?? []),
    owner?.email ? sendOrderToOwner(restaurant, order, orderItems ?? [], owner.email) : Promise.resolve(),
  ]);

  const currency = currencyOf(restaurant);
  return corsJson(
    {
      order: {
        id: order.id,
        number: order.number,
        type: order.type,
        date: order.date,
        time,
        status: order.status,
        totalCents: order.total_cents,
        total: formatMoney(order.total_cents, currency, asLang(lang)),
      },
    },
    201
  );
}
