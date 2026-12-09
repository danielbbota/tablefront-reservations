import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import { nowInTimezone } from '@/lib/availability';
import { addMonths, monthEnd, monthStart, monthTotals, occupancySummary, parseMonth } from '@/lib/classes/fees';
import { asLang, getT, LOCALE } from '@/lib/i18n';
import { formatMoney } from '@/lib/money';
import {
  classSettingsOf,
  currencyOf,
  type ClassBooking,
  type ClassPayment,
  type ClassPlan,
  type ClassSession,
  type ClassStudent,
} from '@/lib/types';

const card = 'rounded-2xl border border-linen bg-white shadow-card';

/**
 * The month at a glance: how full the classes were, who came, who is new,
 * and the fees received against what was expected. Back office only.
 */
export default async function SummaryPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: monthParam } = await searchParams;
  const { supabase, business } = await requireBusiness('classes');
  const lang = asLang(business.language);
  const t = getT(lang);
  const today = nowInTimezone(business.timezone).date;
  const { feeDueDay } = classSettingsOf(business);
  const money = (cents: number) => formatMoney(cents, currencyOf(business), lang);

  const current = monthStart(today);
  const month = parseMonth(monthParam) ?? current;
  const next = monthEnd(month);

  const [{ data: sessionRows }, { data: studentRows }, { data: planRows }, { data: paymentRows }] = await Promise.all([
    supabase
      .from('class_sessions')
      .select('id, date, capacity, status, class_name, color')
      .gte('date', month)
      .lt('date', next)
      .returns<Pick<ClassSession, 'id' | 'date' | 'capacity' | 'status' | 'class_name' | 'color'>[]>(),
    supabase.from('class_students').select('*').returns<ClassStudent[]>(),
    supabase.from('class_plans').select('*').returns<ClassPlan[]>(),
    supabase.from('class_payments').select('*').eq('month', month).returns<ClassPayment[]>(),
  ]);
  // Classes still to come have no attendance yet: the picture is of what already happened.
  const sessions = (sessionRows ?? []).filter((s) => s.date <= today);
  const comingUp = (sessionRows ?? []).length - sessions.length;
  const ids = sessions.map((s) => s.id);
  const { data: bookingRows } = ids.length
    ? await supabase
        .from('class_bookings')
        .select('session_id, status, attendance, is_new')
        .in('session_id', ids)
        .returns<Pick<ClassBooking, 'session_id' | 'status' | 'attendance' | 'is_new'>[]>()
    : { data: [] };
  const bookings = bookingRows ?? [];

  const all = occupancySummary(sessions, bookings);
  const planById = new Map((planRows ?? []).map((p) => [p.id, p]));
  const totals = monthTotals(studentRows ?? [], planById, paymentRows ?? [], month, today, feeDueDay);

  const byClass = [...new Set(sessions.map((s) => s.class_name))]
    .map((name) => {
      const own = sessions.filter((s) => s.class_name === name);
      return { name, color: own[0].color, ...occupancySummary(own, bookings) };
    })
    .filter((c) => c.classes > 0)
    .sort((a, b) => b.occupancy - a.occupancy);

  const [y, m] = month.split('-').map(Number);
  const monthLabel = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(LOCALE[lang], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const monthLink = (target: string, text: string, Icon: typeof ChevronLeft) => (
    <Link
      href={`/classes/summary?month=${target.slice(0, 7)}`}
      aria-label={text}
      className="flex h-11 w-11 items-center justify-center rounded-lg border border-linen bg-white text-espresso transition hover:border-caramel"
    >
      <Icon size={18} aria-hidden />
    </Link>
  );
  const received = totals.expectedCents > 0 ? Math.min(1, totals.receivedCents / totals.expectedCents) : 0;

  return (
    <div className="tf-rise">
      <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">{t('sum.title')}</h1>
      <p className="mt-1.5 text-sm text-espresso/60">{t('sum.subtitle')}</p>

      <div className="mt-6 flex items-center gap-2">
        {monthLink(addMonths(month, -1), t('fee.prevMonth'), ChevronLeft)}
        <p className="min-w-0 flex-1 text-center font-serif text-lg font-semibold text-espresso first-letter:uppercase sm:flex-none sm:px-4">
          {monthLabel}
        </p>
        {month < current && monthLink(addMonths(month, 1), t('fee.nextMonth'), ChevronRight)}
        {month !== current && (
          <Link
            href="/classes/summary"
            className="ml-1 flex min-h-11 items-center rounded-lg bg-caramel px-4 text-sm font-semibold text-espresso transition hover:opacity-90"
          >
            {t('fee.thisMonth')}
          </Link>
        )}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { k: t('sum.classes'), v: String(all.classes), sub: all.cancelledClasses ? t('sum.cancelled', { n: String(all.cancelledClasses) }) : comingUp ? t('sum.comingUp', { n: String(comingUp) }) : '' },
          { k: t('sum.occupancy'), v: pct(all.occupancy), sub: t('sum.places', { booked: String(all.booked), places: String(all.places) }) },
          { k: t('sum.attendance'), v: String(all.attended), sub: t('sum.noShows', { n: String(all.noShows) }) },
          { k: t('sum.newStudents'), v: String(all.newStudents), sub: '' },
        ].map((x) => (
          <div key={x.k} className={`${card} p-4`}>
            <dt className="text-xs font-medium text-espresso/60">{x.k}</dt>
            <dd className="tabular mt-1 font-serif text-2xl font-semibold text-espresso">{x.v}</dd>
            {x.sub && <dd className="mt-0.5 text-xs text-espresso/60">{x.sub}</dd>}
          </div>
        ))}
      </dl>

      <section className={`${card} mt-5 p-5`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-lg font-semibold text-espresso">{t('fee.title')}</h2>
          <Link href={`/classes/fees?month=${month.slice(0, 7)}`} className="text-sm font-semibold text-terracotta hover:underline">
            {t('sum.seeFees')}
          </Link>
        </div>
        {totals.members === 0 ? (
          <p className="mt-2 text-sm text-espresso/60">{t('sum.noFees')}</p>
        ) : (
          <>
            <div
              role="img"
              aria-label={t('sum.receivedOf', { received: money(totals.receivedCents), expected: money(totals.expectedCents) })}
              className="mt-3 h-2.5 overflow-hidden rounded-full bg-sand"
            >
              <div className="h-full rounded-full bg-leaf" style={{ width: pct(received) }} />
            </div>
            <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { k: t('fee.received'), v: money(totals.receivedCents), sub: t('fee.paidCount', { n: String(totals.paidCount), total: String(totals.members) }), tone: 'text-leaf' },
                { k: t('fee.outstanding'), v: money(totals.outstandingCents), sub: t('fee.expected', { amount: money(totals.expectedCents) }), tone: 'text-espresso' },
                { k: t('fee.overdue'), v: money(totals.overdueCents), sub: totals.overdueCount === 1 ? t('fee.overdueCount1') : t('fee.overdueCount', { n: String(totals.overdueCount) }), tone: totals.overdueCount ? 'text-wine' : 'text-espresso' },
              ].map((x) => (
                <div key={x.k}>
                  <dt className="text-xs font-medium text-espresso/60">{x.k}</dt>
                  <dd className={`tabular mt-0.5 font-serif text-xl font-semibold ${x.tone}`}>{x.v}</dd>
                  <dd className="text-xs text-espresso/60">{x.sub}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </section>

      <h2 className="mt-8 font-serif text-xl font-semibold text-espresso">{t('sum.byClass')}</h2>
      {byClass.length === 0 ? (
        <p className={`${card} mt-3 p-8 text-center text-sm text-espresso/60`}>{t('sum.empty')}</p>
      ) : (
        <ul className={`${card} mt-3 divide-y divide-linen/60`}>
          {byClass.map((c) => (
            <li key={c.name} className="px-5 py-3.5">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <p className="min-w-0 flex-1 font-medium text-espresso">{c.name}</p>
                <p className="tabular text-sm font-semibold text-espresso">{pct(c.occupancy)}</p>
              </div>
              <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-full bg-sand">
                <div className="h-full rounded-full" style={{ width: pct(c.occupancy), backgroundColor: c.color }} />
              </div>
              <p className="mt-1.5 text-xs text-espresso/60">
                {t('sum.classLine', { classes: String(c.classes), booked: String(c.booked), places: String(c.places), noShows: String(c.noShows) })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
