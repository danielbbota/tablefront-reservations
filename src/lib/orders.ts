import { isClosed, periodsFor, serviceOf, toHHMM, dayOfWeek } from './availability';
import type { Closure, Lang, Restaurant } from './types';

/**
 * Online orders (migration 0014): pick-up and delivery from the restaurant's
 * own menu. Pure rules live here; the database decides prices and totals.
 */

export type OrderType = 'pickup' | 'delivery';
export type OrderStatus = 'new' | 'accepted' | 'ready' | 'completed' | 'cancelled';

export const ORDER_STATUSES: OrderStatus[] = ['new', 'accepted', 'ready', 'completed', 'cancelled'];
/** Orders the kitchen still has to deal with. */
export const OPEN_ORDER_STATUSES: OrderStatus[] = ['new', 'accepted', 'ready'];

export type Order = {
  id: string;
  restaurant_id: string;
  number: number;
  type: OrderType;
  status: OrderStatus;
  date: string;
  time_slot: string;
  guest_name: string;
  guest_phone: string;
  guest_email: string;
  guest_lang: Lang;
  address: string | null;
  notes: string | null;
  subtotal_cents: number;
  delivery_fee_cents: number;
  total_cents: number;
  source: 'widget' | 'manual';
  customer_id: string | null;
  created_at: string;
};

export type OrderItem = {
  id: string;
  order_id: string;
  restaurant_id: string;
  menu_item_id: string | null;
  name: string;
  price_cents: number;
  quantity: number;
  sort: number;
};

export type OrderSettings = {
  enabled: boolean;
  pickup: boolean;
  delivery: boolean;
  prepMinutes: number;
  deliveryExtraMinutes: number;
  deliveryFeeCents: number;
  deliveryMinCents: number;
  deliveryArea: string;
};

type OrderColumns = {
  orders_enabled?: boolean;
  orders_pickup?: boolean;
  orders_delivery?: boolean;
  orders_prep_minutes?: number;
  orders_delivery_extra_minutes?: number;
  orders_delivery_fee_cents?: number;
  orders_delivery_min_cents?: number;
  orders_delivery_area?: string | null;
};

export function orderSettingsOf(restaurant: (Partial<Restaurant> & OrderColumns) | null | undefined): OrderSettings {
  const r = restaurant ?? {};
  return {
    enabled: r.orders_enabled === true,
    pickup: r.orders_pickup !== false,
    delivery: r.orders_delivery === true,
    prepMinutes: r.orders_prep_minutes ?? 30,
    deliveryExtraMinutes: r.orders_delivery_extra_minutes ?? 15,
    deliveryFeeCents: r.orders_delivery_fee_cents ?? 0,
    deliveryMinCents: r.orders_delivery_min_cents ?? 0,
    deliveryArea: (r.orders_delivery_area ?? '').trim(),
  };
}

/** The ways of ordering a restaurant offers right now. */
export function orderTypes(settings: OrderSettings): OrderType[] {
  if (!settings.enabled) return [];
  return [settings.pickup ? 'pickup' : null, settings.delivery ? 'delivery' : null].filter(
    (t): t is OrderType => t !== null
  );
}

/** Times are offered every quarter of an hour. */
export const ORDER_STEP_MINUTES = 15;
/** Today and the six days after it. */
export const ORDER_HORIZON_DAYS = 6;

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Times ("HH:MM") an order can be asked for on a date: inside opening hours,
 * not on a closed day or service, and never sooner than the kitchen needs
 * (preparation time, plus the trip for a delivery).
 */
export function orderSlots(
  restaurant: Pick<Restaurant, 'operating_hours'>,
  settings: OrderSettings,
  type: OrderType,
  date: string,
  now: { date: string; minutes: number },
  closures: Closure[] = []
): string[] {
  if (date < now.date || date > addDays(now.date, ORDER_HORIZON_DAYS)) return [];
  const hours = restaurant.operating_hours?.[String(dayOfWeek(date))];
  const lead = settings.prepMinutes + (type === 'delivery' ? settings.deliveryExtraMinutes : 0);
  const earliest = date === now.date ? now.minutes + lead : 0;
  const slots: string[] = [];
  for (const { open, close } of periodsFor(hours)) {
    // The first order of a service is ready one preparation after opening.
    const first = Math.ceil(Math.max(open + lead, earliest) / ORDER_STEP_MINUTES) * ORDER_STEP_MINUTES;
    for (let t = first; t <= close; t += ORDER_STEP_MINUTES) {
      const time = toHHMM(t);
      // Closures are per service; ask about the service the kitchen works in.
      const service = serviceOf(hours, toHHMM(Math.min(t, close - 1)));
      if (!isClosed(closures, date, service)) slots.push(time);
    }
  }
  return slots;
}

/** Statuses an owner can move an order to from where it is. */
export function nextStatuses(status: OrderStatus): OrderStatus[] {
  switch (status) {
    case 'new':
      return ['accepted', 'cancelled'];
    case 'accepted':
      return ['ready', 'cancelled'];
    case 'ready':
      return ['completed', 'cancelled'];
    default:
      return [];
  }
}

/** What the database refuses, mapped to a stable code for the widget. */
export const ORDER_ERRORS = [
  'ORDERS_CLOSED',
  'ORDER_TYPE_UNAVAILABLE',
  'ORDER_ADDRESS_REQUIRED',
  'ORDER_EMPTY',
  'ORDER_ITEMS_INVALID',
  'ORDER_ITEM_UNAVAILABLE',
  'ORDER_BELOW_MINIMUM',
] as const;
export type OrderError = (typeof ORDER_ERRORS)[number];

export function orderErrorOf(error: { message?: string } | null | undefined): OrderError | null {
  const message = error?.message ?? '';
  return ORDER_ERRORS.find((code) => message.includes(code)) ?? null;
}
