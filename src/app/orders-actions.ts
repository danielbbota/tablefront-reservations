'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { asLang, getT } from '@/lib/i18n';
import { parseMoney } from '@/lib/money';
import { ORDER_STATUSES, nextStatuses, type Order, type OrderStatus } from '@/lib/orders';
import { sendOrderStatus } from '@/lib/orders-email';
import { businessTypeOf, type Restaurant } from '@/lib/types';

/**
 * Dashboard actions for online orders. Everything runs through the owner's
 * cookie client, so RLS scopes it to the owner's own restaurant.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function context() {
  const supabase = await createServerSupabase();
  const { data: business } = await supabase.from('restaurants').select('*').single<Restaurant>();
  if (!business) redirect('/login');
  if (businessTypeOf(business) !== 'restaurant') redirect('/');
  return { supabase, business, t: getT(asLang(business.language)) };
}

/** Accept, mark as ready, hand over or cancel: one step from where the order is. */
export async function setOrderStatus(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  const to = String(formData.get('status') ?? '') as OrderStatus;
  const back = formData.get('view') === 'history' ? '/orders?view=history' : '/orders';
  if (!UUID_RE.test(id) || !ORDER_STATUSES.includes(to)) redirect(back);
  const { supabase, business } = await context();

  const { data: current } = await supabase.from('orders').select('*').eq('id', id).maybeSingle<Order>();
  if (!current || !nextStatuses(current.status).includes(to)) redirect(back);

  // The status it was read in is part of the update: two people pressing at
  // once cannot both move it (and the customer gets one email, not two).
  const { data: moved } = await supabase
    .from('orders')
    .update({ status: to })
    .eq('id', id)
    .eq('status', current.status)
    .select('*')
    .maybeSingle<Order>();
  if (moved) await sendOrderStatus(business, moved);

  revalidatePath('/orders');
  redirect(back);
}

export async function saveOrderSettings(formData: FormData) {
  const { supabase, business, t } = await context();
  const fail = (message: string): never => redirect(`/orders/settings?error=${encodeURIComponent(message)}`);

  const enabled = formData.get('enabled') === 'on';
  const pickup = formData.get('pickup') === 'on';
  const delivery = formData.get('delivery') === 'on';
  if (enabled && !pickup && !delivery) fail(t('ord.set.needType'));

  const minutes = (key: string) => {
    const raw = String(formData.get(key) ?? '').trim();
    const n = raw === '' ? 0 : Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= 240 ? n : null;
  };
  const cents = (key: string) => {
    const raw = String(formData.get(key) ?? '').trim();
    return raw === '' ? 0 : parseMoney(raw);
  };
  const prep = minutes('prep');
  const extra = minutes('extra');
  const fee = cents('fee');
  const min = cents('min');
  if (prep === null || extra === null || fee === null || min === null || fee > 1_000_000 || min > 10_000_000) {
    fail(t('ord.set.invalid'));
  }

  const { error } = await supabase
    .from('restaurants')
    .update({
      orders_enabled: enabled,
      orders_pickup: pickup,
      orders_delivery: delivery,
      orders_prep_minutes: prep,
      orders_delivery_extra_minutes: extra,
      orders_delivery_fee_cents: fee,
      orders_delivery_min_cents: min,
      orders_delivery_area: String(formData.get('area') ?? '').trim().slice(0, 300) || null,
    })
    .eq('id', business.id);
  if (error) fail(error.message);

  revalidatePath('/orders');
  redirect('/orders/settings?saved=1');
}
