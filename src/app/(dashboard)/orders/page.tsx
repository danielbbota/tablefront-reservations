import Link from 'next/link';
import { Bike, MapPin, Phone, Settings, ShoppingBag, StickyNote } from 'lucide-react';
import { setOrderStatus } from '@/app/orders-actions';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { requireBusiness } from '@/lib/business';
import { displayDate } from '@/lib/date-display';
import { asLang, getT, type TKey } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import {
  OPEN_ORDER_STATUSES,
  nextStatuses,
  orderSettingsOf,
  type Order,
  type OrderItem,
  type OrderStatus,
} from '@/lib/orders';
import { currencyOf } from '@/lib/types';
import AutoRefresh from './auto-refresh';

const PILL: Record<OrderStatus, string> = {
  new: 'bg-terracotta/15 text-terracotta',
  accepted: 'bg-caramel/20 text-espresso',
  ready: 'bg-leaf/15 text-leaf',
  completed: 'bg-sand text-espresso/60',
  cancelled: 'bg-wine/10 text-wine',
};

const HISTORY_LIMIT = 100;

/**
 * Online orders as they come in: one card per order, with the next step as a
 * button. Works the same on a phone at the counter and on a desktop.
 */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const history = view === 'history';
  const { supabase, business } = await requireBusiness('restaurant');
  const lang = asLang(business.language);
  const t = getT(lang);
  const settings = orderSettingsOf(business);
  const today = nowInTimezone(business.timezone).date;
  const money = (cents: number) => formatMoney(cents, currencyOf(business), lang);

  const base = supabase.from('orders').select('*');
  const { data: orderRows } = history
    ? await base
        .in('status', ['completed', 'cancelled'])
        .order('date', { ascending: false })
        .order('time_slot', { ascending: false })
        .limit(HISTORY_LIMIT)
        .returns<Order[]>()
    : await base.in('status', OPEN_ORDER_STATUSES).order('date').order('time_slot').returns<Order[]>();
  const orders = orderRows ?? [];
  const { data: itemRows } = orders.length
    ? await supabase
        .from('order_items')
        .select('*')
        .in('order_id', orders.map((o) => o.id))
        .order('sort')
        .returns<OrderItem[]>()
    : { data: [] as OrderItem[] };
  const itemsOf = (id: string) => (itemRows ?? []).filter((i) => i.order_id === id);

  const tab = (href: string, label: string, on: boolean) => (
    <Link
      href={href}
      aria-current={on ? 'page' : undefined}
      className={`flex min-h-10 items-center rounded-full px-4 text-sm font-semibold transition-colors ${
        on ? 'bg-espresso text-cream' : 'text-espresso/60 hover:text-espresso'
      }`}
    >
      {label}
    </Link>
  );

  return (
    <div>
      {!history && <AutoRefresh seconds={30} />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-serif text-3xl font-semibold text-espresso">{t('ord.title')}</h1>
          <p className="mt-1 max-w-xl text-sm text-espresso/60">{t('ord.subtitle')}</p>
        </div>
        <Link
          href="/orders/settings"
          className="flex min-h-11 items-center gap-2 rounded-full border border-linen bg-white px-4 text-sm font-semibold text-espresso shadow-card transition-colors hover:border-caramel"
        >
          <Settings size={15} aria-hidden className="text-caramel" />
          {t('ord.settings')}
        </Link>
      </div>

      {!settings.enabled && (
        <p className="mt-5 rounded-2xl border border-caramel/40 bg-caramel/10 px-4 py-3 text-sm text-espresso">
          {t('ord.off')}
        </p>
      )}

      <div className="mt-5 inline-flex rounded-full border border-linen bg-white p-1 shadow-card">
        {tab('/orders', t('ord.tab.open'), !history)}
        {tab('/orders?view=history', t('ord.tab.history'), history)}
      </div>

      {orders.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-linen bg-white/60 px-5 py-10 text-center text-sm text-espresso/60">
          {t(history ? 'ord.empty.history' : 'ord.empty.open')}
        </p>
      ) : (
        <ul className="mt-5 grid gap-4 lg:grid-cols-2">
          {orders.map((order) => {
            const Icon = order.type === 'delivery' ? Bike : ShoppingBag;
            const steps = nextStatuses(order.status);
            return (
              <li key={order.id} className="rounded-2xl border border-linen bg-white p-4 shadow-card sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-espresso/50">
                      <Icon size={14} aria-hidden className="text-caramel" />
                      {t(`ord.type.${order.type}` as TKey)} · #{order.number}
                    </p>
                    <p className="tabular mt-1 font-serif text-2xl font-semibold text-espresso">
                      {normalizeSlot(order.time_slot)}
                      {order.date !== today && (
                        <span className="ml-2 font-sans text-sm font-medium text-espresso/60">{displayDate(order.date)}</span>
                      )}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${PILL[order.status]}`}>
                    {t(`ord.status.${order.status}` as TKey)}
                  </span>
                </div>

                <p className="mt-3 font-semibold text-espresso">{order.guest_name}</p>
                {order.guest_phone && (
                  <a
                    href={`tel:${order.guest_phone.replace(/\s+/g, '')}`}
                    className="mt-1 inline-flex min-h-8 items-center gap-1.5 text-sm text-espresso/70 hover:text-espresso"
                  >
                    <Phone size={13} aria-hidden className="text-espresso/40" />
                    {order.guest_phone}
                  </a>
                )}
                {order.address && (
                  <p className="mt-1 flex items-start gap-1.5 text-sm text-espresso/80">
                    <MapPin size={13} aria-hidden className="mt-1 shrink-0 text-espresso/40" />
                    <span className="min-w-0 break-words">{order.address}</span>
                  </p>
                )}

                <ul className="mt-3 space-y-1.5 border-t border-linen pt-3 text-sm text-espresso">
                  {itemsOf(order.id).map((item) => (
                    <li key={item.id} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words">
                        <span className="tabular font-semibold">{item.quantity} ×</span> {item.name}
                      </span>
                      <span className="tabular shrink-0 text-espresso/60">{money(item.price_cents * item.quantity)}</span>
                    </li>
                  ))}
                </ul>
                {order.notes && (
                  <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-cream px-3 py-2 text-sm text-espresso">
                    <StickyNote size={13} aria-hidden className="mt-1 shrink-0 text-caramel" />
                    <span className="min-w-0 break-words">{order.notes}</span>
                  </p>
                )}

                <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-linen pt-3">
                  <span className="text-sm text-espresso/60">
                    {t('ord.total')}
                    {order.delivery_fee_cents > 0 && ` (${t('ord.deliveryFee').toLowerCase()} ${money(order.delivery_fee_cents)})`}
                  </span>
                  <span className="tabular font-serif text-xl font-semibold text-espresso">{money(order.total_cents)}</span>
                </div>

                {steps.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {steps.map((to) => {
                      const label =
                        to === 'completed' ? t(`ord.do.completed.${order.type}` as TKey) : t(`ord.do.${to}` as TKey);
                      return (
                        <form key={to} action={setOrderStatus} className={to === 'cancelled' ? 'ml-auto' : 'flex-1'}>
                          <input type="hidden" name="id" value={order.id} />
                          <input type="hidden" name="status" value={to} />
                          <button
                            type="submit"
                            className={
                              to === 'cancelled'
                                ? 'min-h-11 rounded-lg px-3 text-sm font-semibold text-wine hover:bg-wine/10'
                                : 'min-h-11 w-full rounded-lg bg-espresso px-5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]'
                            }
                          >
                            {label}
                          </button>
                        </form>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
