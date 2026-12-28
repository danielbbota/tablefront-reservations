import 'server-only';
import { normalizeSlot } from './availability';
import { appUrl, send } from './email';
import { asLang, getT, LOCALE } from './i18n';
import { formatMoney } from './money';
import type { Order, OrderItem } from './orders';
import { currencyOf, type Lang, type Restaurant } from './types';

/** Emails for online orders. Plain text, like every other TableFront email. */

function when(lang: Lang, order: Order): string {
  const [y, m, d] = order.date.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  return `${date} ${getT(lang)('email.at')} ${normalizeSlot(order.time_slot)}`;
}

export function orderSummary(lang: Lang, restaurant: Restaurant, order: Order, items: OrderItem[]): string {
  const t = getT(lang);
  const money = (cents: number) => formatMoney(cents, currencyOf(restaurant), lang);
  return [
    `${t(order.type === 'delivery' ? 'ord.type.delivery' : 'ord.type.pickup')}: ${when(lang, order)}`,
    order.address ? `${t('ord.address')}: ${order.address}` : null,
    '',
    ...items.map((i) => `${i.quantity} × ${i.name}  ${money(i.price_cents * i.quantity)}`),
    '',
    order.delivery_fee_cents > 0 ? `${t('ord.deliveryFee')}: ${money(order.delivery_fee_cents)}` : null,
    `${t('ord.total')}: ${money(order.total_cents)} (${t('ord.payOnSite')})`,
    order.notes ? `${t('email.notes')}: ${order.notes}` : null,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export async function sendOrderReceived(restaurant: Restaurant, order: Order, items: OrderItem[]) {
  const lang = asLang(order.guest_lang);
  const t = getT(lang);
  await send(
    order.guest_email,
    `${t('ord.email.guest.subject', { n: `#${order.number}` })} — ${restaurant.name}`,
    `${t('ord.email.guest.body', { name: order.guest_name, restaurant: restaurant.name })}\n\n${orderSummary(
      lang,
      restaurant,
      order,
      items
    )}\n\n${t('ord.email.change')}`
  );
}

export async function sendOrderToOwner(restaurant: Restaurant, order: Order, items: OrderItem[], ownerEmail: string) {
  const lang = asLang(restaurant.language);
  const t = getT(lang);
  await send(
    ownerEmail,
    `${t('ord.email.owner.subject', { n: `#${order.number}` })} — ${order.guest_name}, ${normalizeSlot(order.time_slot)}`,
    `${t('ord.email.owner.body', { restaurant: restaurant.name })}\n${appUrl()}/orders\n\n${orderSummary(
      lang,
      restaurant,
      order,
      items
    )}\n\n${t('email.name')}: ${order.guest_name}\n${t('email.phone')}: ${order.guest_phone}\n${t('form.email')}: ${order.guest_email}`
  );
}

/** Tells the customer their order was accepted, is ready or was cancelled. */
export async function sendOrderStatus(restaurant: Restaurant, order: Order) {
  if (order.status !== 'accepted' && order.status !== 'ready' && order.status !== 'cancelled') return;
  const lang = asLang(order.guest_lang);
  const t = getT(lang);
  const vars = { restaurant: restaurant.name, time: normalizeSlot(order.time_slot) };
  const body =
    order.status === 'cancelled'
      ? t('ord.email.cancelled.body', vars)
      : `${t(`ord.email.${order.status}.${order.type}`, vars)}\n\n${t('ord.total')}: ${formatMoney(
          order.total_cents,
          currencyOf(restaurant),
          lang
        )} (${t('ord.payOnSite')})`;
  await send(
    order.guest_email,
    `${t(`ord.email.${order.status}.subject`, { n: `#${order.number}` })} — ${restaurant.name}`,
    body
  );
}
