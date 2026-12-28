import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { nowInTimezone } from '@/lib/availability';
import { loadBusiness } from '@/lib/business';
import { addMonths, monthEnd, monthStart, parseMonth } from '@/lib/classes/fees';
import { asLang, getT, LOCALE, type TKey } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import { change, rank, summarize, summarizeStays } from '@/lib/summary';
import { loadSummary } from '@/lib/summary-data';
import { currencyOf } from '@/lib/types';

const card = 'rounded-2xl border border-linen bg-white shadow-card';

type Bar = { key: string; label: string; value: number; text?: string };

/** Horizontal bars, longest = full width. Numbers are always written out. */
function Bars({ title, bars, tone = 'bg-caramel' }: { title: string; bars: Bar[]; tone?: string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <section className={`${card} p-5`}>
      <h2 className="font-serif text-lg font-semibold text-espresso">{title}</h2>
      <ul className="mt-3 space-y-2.5">
        {bars.map((b) => (
          <li key={b.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-espresso first-letter:uppercase">{b.label}</span>
              <span className="tabular shrink-0 font-semibold text-espresso">{b.text ?? b.value}</span>
            </div>
            <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-sand">
              <div className={`h-full rounded-full ${tone}`} style={{ width: `${(b.value / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The month at a glance for tables, appointments and stays. Numbers only come
 * from the reservations: no money moves or is recorded here.
 */
export default async function BusinessSummaryPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: monthParam } = await searchParams;
  const { supabase, business } = await loadBusiness();
  if (!business) notFound();
  const lang = asLang(business.language);
  const t = getT(lang);
  const today = nowInTimezone(business.timezone).date;
  const current = monthStart(today);
  const month = parseMonth(monthParam) ?? current;

  const data = await loadSummary(supabase, business, month);
  if (!data) redirect('/classes/summary');

  const money = (cents: number) => formatMoney(cents, currencyOf(business), lang);
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const now = summarize(data.rows, data.returning);
  const before = summarize(data.previous, new Set());

  const [y, m] = month.split('-').map(Number);
  const monthLabel = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(LOCALE[lang], { month: 'long', year: 'numeric', timeZone: 'UTC' });
  // 2024-01-01 was a Monday.
  const weekday = (i: number) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(LOCALE[lang], { weekday: 'long', timeZone: 'UTC' });
  const delta = (value: number, previous: number) => {
    const c = change(value, previous);
    return c === null ? '' : t('biz.vsPrevious', { pct: `${c > 0 ? '+' : ''}${c}%` });
  };

  const reservationsLabel = data.kind === 'appointments' ? t('biz.appointments') : t('biz.reservations');
  const stays = data.kind === 'stays' ? summarizeStays(
    data.stays.map((s) => ({ unitId: s.unit_id, checkIn: s.check_in, checkOut: s.check_out, status: s.status, noShow: s.stay_status === 'no_show', totalCents: s.total_cents })),
    data.units.map((u) => u.id),
    month,
    monthEnd(month)
  ) : null;
  const kept = data.kind === 'appointments' ? data.appointments.filter((a) => a.status === 'confirmed' && a.service_status !== 'no_show') : [];
  const valueCents = kept.reduce((s, a) => s + a.price_cents, 0);

  const cards: { k: string; v: string; sub: string; bad?: boolean }[] = [
    { k: reservationsLabel, v: String(now.reservations), sub: delta(now.reservations, before.reservations) },
    data.kind === 'restaurant'
      ? { k: t('biz.guests'), v: String(now.guests), sub: delta(now.guests, before.guests) }
      : data.kind === 'appointments'
        ? { k: t('biz.value'), v: money(valueCents), sub: t('biz.valueHint') }
        : { k: t('biz.occupancy'), v: pct(stays!.occupancy), sub: t('biz.occupancyHint', { nights: String(stays!.nights), available: String(stays!.available) }) },
    { k: t('biz.noShows'), v: String(now.noShows), sub: now.noShows ? t('biz.noShowRate', { pct: pct(now.noShowRate) }) : '', bad: now.noShows > 0 },
    { k: t('biz.cancellations'), v: String(now.cancellations), sub: '' },
  ];
  if (stays) {
    cards.push(
      { k: t('biz.revenue'), v: money(stays.revenueCents), sub: t('biz.revenueHint') },
      { k: t('biz.averageStay'), v: t('biz.nightsN', { n: stays.averageNights.toFixed(1).replace(/\.0$/, '') }), sub: '' }
    );
  }

  const known = now.newCustomers + now.returningCustomers;
  const empty = data.rows.length === 0 && (!stays || stays.nights === 0);
  const monthLink = (target: string, text: string, Icon: typeof ChevronLeft) => (
    <Link
      href={`/summary?month=${target.slice(0, 7)}`}
      aria-label={text}
      className="flex h-11 w-11 items-center justify-center rounded-lg border border-linen bg-white text-espresso transition hover:border-caramel"
    >
      <Icon size={18} aria-hidden />
    </Link>
  );

  return (
    <div className="tf-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">{t('biz.title')}</h1>
          <p className="mt-1.5 text-sm text-espresso/60">{t('biz.subtitle')}</p>
        </div>
        <a
          href={`/summary/export?month=${month.slice(0, 7)}`}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-linen bg-white px-4 text-sm font-semibold text-espresso transition hover:border-caramel"
        >
          <Download size={15} aria-hidden />
          {t('biz.export')}
        </a>
      </div>

      <div className="mt-6 flex items-center gap-2">
        {monthLink(addMonths(month, -1), t('fee.prevMonth'), ChevronLeft)}
        <p className="min-w-0 flex-1 text-center font-serif text-lg font-semibold text-espresso first-letter:uppercase sm:flex-none sm:px-4">
          {monthLabel}
        </p>
        {monthLink(addMonths(month, 1), t('fee.nextMonth'), ChevronRight)}
        {month !== current && (
          <Link href="/summary" className="ml-1 flex min-h-11 items-center rounded-lg bg-caramel px-4 text-sm font-semibold text-espresso transition hover:opacity-90">
            {t('fee.thisMonth')}
          </Link>
        )}
      </div>

      <dl className={`mt-4 grid grid-cols-2 gap-3 ${stays ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
        {cards.map((x) => (
          <div key={x.k} className={`${card} p-4`}>
            <dt className="text-xs font-medium text-espresso/60">{x.k}</dt>
            <dd className={`tabular mt-1 font-serif text-2xl font-semibold ${x.bad ? 'text-wine' : 'text-espresso'}`}>{x.v}</dd>
            {x.sub && <dd className="mt-0.5 text-xs text-espresso/60">{x.sub}</dd>}
          </div>
        ))}
      </dl>

      {empty ? (
        <p className={`${card} mt-5 p-8 text-center text-sm text-espresso/60`}>{t('biz.empty')}</p>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <section className={`${card} p-5`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-serif text-lg font-semibold text-espresso">{t('biz.customers')}</h2>
              <Link href="/customers" className="text-sm font-semibold text-terracotta hover:underline">{t('nav.customers')}</Link>
            </div>
            <div
              role="img"
              aria-label={`${t('biz.new')}: ${now.newCustomers}, ${t('biz.returning')}: ${now.returningCustomers}`}
              className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-sand"
            >
              <div className="h-full bg-caramel" style={{ width: known ? pct(now.newCustomers / known) : '0%' }} />
              <div className="h-full bg-leaf" style={{ width: known ? pct(now.returningCustomers / known) : '0%' }} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3">
              {[
                { k: t('biz.new'), v: now.newCustomers, dot: 'bg-caramel' },
                { k: t('biz.returning'), v: now.returningCustomers, dot: 'bg-leaf' },
              ].map((x) => (
                <div key={x.k}>
                  <dt className="flex items-center gap-1.5 text-xs font-medium text-espresso/60">
                    <span aria-hidden className={`h-2 w-2 rounded-full ${x.dot}`} />
                    {x.k}
                  </dt>
                  <dd className="tabular mt-0.5 font-serif text-xl font-semibold text-espresso">{x.v}</dd>
                </div>
              ))}
            </dl>
            {now.withoutCustomer > 0 && (
              <p className="mt-3 text-xs text-espresso/60">{t('biz.withoutCustomer', { n: String(now.withoutCustomer) })}</p>
            )}
          </section>

          {now.bySource.length > 0 && (
            <Bars
              title={t('biz.source')}
              tone="bg-terracotta"
              bars={now.bySource.map((s) => ({ key: s.key, label: t(`source.${s.key}` as TKey), value: s.count }))}
            />
          )}

          {stays && data.kind === 'stays' && (
            <Bars
              title={t('biz.byUnit')}
              tone="bg-leaf"
              bars={stays.byUnit.map((u) => ({
                key: u.unitId,
                label: data.units.find((x) => x.id === u.unitId)?.name ?? '—',
                value: u.nights,
                text: `${pct(u.occupancy)} · ${t('biz.nightsN', { n: String(u.nights) })}`,
              }))}
            />
          )}

          {data.kind === 'appointments' && kept.length > 0 && (
            <>
              <Bars
                title={t('biz.byService')}
                bars={rank(kept, (a) => a.service_id ?? a.service_name, (a) => a.service_name, (a) => a.price_cents).map((r) => ({
                  key: r.key,
                  label: r.label,
                  value: r.count,
                  text: `${r.count} · ${money(r.cents)}`,
                }))}
              />
              <Bars
                title={t('biz.byStaff')}
                tone="bg-leaf"
                bars={rank(kept, (a) => a.staff_id, (a) => data.staff.find((s) => s.id === a.staff_id)?.name ?? '—', (a) => a.price_cents).map((r) => ({
                  key: r.key,
                  label: r.label,
                  value: r.count,
                  text: `${r.count} · ${money(r.cents)}`,
                }))}
              />
            </>
          )}

          {now.reservations > 0 && (
            <Bars title={t('biz.weekdays')} bars={now.byWeekday.map((value, i) => ({ key: String(i), label: weekday(i), value }))} />
          )}
          {now.byHour.length > 0 && (
            <Bars
              title={t('biz.hours')}
              tone="bg-terracotta"
              bars={now.byHour.map((h) => ({ key: String(h.hour), label: `${String(h.hour).padStart(2, '0')}:00`, value: h.guests }))}
            />
          )}
        </div>
      )}
    </div>
  );
}
