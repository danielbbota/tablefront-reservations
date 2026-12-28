import { describe, expect, it } from 'vitest';
import { nextStatuses, orderErrorOf, orderSettingsOf, orderSlots, orderTypes } from '@/lib/orders';
import type { Closure, OperatingHours } from '@/lib/types';

const day = (open: string, close: string, extra: object = {}) => ({ open, close, closed: false, ...extra });
// 2030-01-07 is a Monday.
const hours: OperatingHours = {
  '0': { open: '12:00', close: '22:00', closed: true },
  '1': day('12:00', '15:00', { open2: '19:00', close2: '22:00' }),
  '2': day('18:00', '22:00'),
  '3': day('18:00', '22:00'),
  '4': day('18:00', '22:00'),
  '5': day('18:00', '22:00'),
  '6': day('18:00', '22:00'),
};
const restaurant = { operating_hours: hours };
const settings = orderSettingsOf({ orders_enabled: true, orders_delivery: true, orders_prep_minutes: 30, orders_delivery_extra_minutes: 15 });

describe('orderSettingsOf / orderTypes', () => {
  it('offers nothing until the owner switches orders on', () => {
    expect(orderTypes(orderSettingsOf({}))).toEqual([]);
    expect(orderTypes(orderSettingsOf(null))).toEqual([]);
  });
  it('offers pick-up by default and delivery only when chosen', () => {
    expect(orderTypes(orderSettingsOf({ orders_enabled: true }))).toEqual(['pickup']);
    expect(orderTypes(settings)).toEqual(['pickup', 'delivery']);
    expect(orderTypes(orderSettingsOf({ orders_enabled: true, orders_pickup: false, orders_delivery: true }))).toEqual(['delivery']);
  });
});

describe('orderSlots', () => {
  const morning = { date: '2030-01-07', minutes: 9 * 60 };

  it('offers every quarter of an hour of both services, one preparation after opening', () => {
    const slots = orderSlots(restaurant, settings, 'pickup', '2030-01-07', morning);
    expect(slots[0]).toBe('12:30');
    expect(slots).toContain('15:00');
    expect(slots).not.toContain('15:15');
    expect(slots).not.toContain('19:15');
    expect(slots).toContain('19:30');
    expect(slots.at(-1)).toBe('22:00');
  });

  it('never offers sooner than the kitchen needs, and a delivery needs longer', () => {
    const now = { date: '2030-01-07', minutes: 13 * 60 + 5 };
    expect(orderSlots(restaurant, settings, 'pickup', '2030-01-07', now)[0]).toBe('13:45');
    expect(orderSlots(restaurant, settings, 'delivery', '2030-01-07', now)[0]).toBe('14:00');
  });

  it('offers nothing once it is too late today, on a closed weekday, in the past or beyond a week', () => {
    expect(orderSlots(restaurant, settings, 'pickup', '2030-01-07', { date: '2030-01-07', minutes: 21 * 60 + 45 })).toEqual([]);
    expect(orderSlots(restaurant, settings, 'pickup', '2030-01-13', morning)).toEqual([]);
    expect(orderSlots(restaurant, settings, 'pickup', '2030-01-06', morning)).toEqual([]);
    expect(orderSlots(restaurant, settings, 'pickup', '2030-01-14', morning)).toEqual([]);
    expect(orderSlots(restaurant, settings, 'pickup', '2030-01-12', morning).length).toBeGreaterThan(0);
  });

  it('respects a closure of one service or of the whole day', () => {
    const closure = (service: Closure['service']) =>
      [{ id: 'c', restaurant_id: 'r', start_date: '2030-01-07', end_date: '2030-01-07', service, reason: null }] as unknown as Closure[];
    const lunchOff = orderSlots(restaurant, settings, 'pickup', '2030-01-07', morning, closure('lunch'));
    expect(lunchOff[0]).toBe('19:30');
    expect(orderSlots(restaurant, settings, 'pickup', '2030-01-07', morning, closure('all'))).toEqual([]);
  });
});

describe('nextStatuses / orderErrorOf', () => {
  it('moves an order forward one step at a time, or cancels it', () => {
    expect(nextStatuses('new')).toEqual(['accepted', 'cancelled']);
    expect(nextStatuses('accepted')).toEqual(['ready', 'cancelled']);
    expect(nextStatuses('ready')).toEqual(['completed', 'cancelled']);
    expect(nextStatuses('completed')).toEqual([]);
    expect(nextStatuses('cancelled')).toEqual([]);
  });
  it('reads the database refusal out of an error', () => {
    expect(orderErrorOf({ message: 'ERROR: ORDER_BELOW_MINIMUM' })).toBe('ORDER_BELOW_MINIMUM');
    expect(orderErrorOf({ message: 'something else' })).toBeNull();
  });
});
