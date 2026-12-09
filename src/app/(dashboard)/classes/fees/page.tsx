import Link from 'next/link';
import { ChevronLeft, ChevronRight, EyeOff, Wallet } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import { deletePlan, recordPayment, savePlan, undoPayment } from '@/app/classes-fees-actions';
import { nowInTimezone } from '@/lib/availability';
import {
  addMonths,
  feeOf,
  feeStatus,
  monthStart,
  monthTotals,
  parseMonth,
  PAYMENT_METHODS,
  type FeeStatus,
} from '@/lib/classes/fees';
import { asLang, getT, LOCALE, type TKey } from '@/lib/i18n';
import { formatMoney, moneyInput } from '@/lib/money';
import { classSettingsOf, currencyOf, type ClassPayment, type ClassPlan, type ClassStudent } from '@/lib/types';

const input =
  'rounded-lg border border-linen bg-white px-3 py-2.5 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30';
const label = 'block text-sm font-medium text-espresso';
const card = 'rounded-2xl border border-linen bg-white shadow-card';
const primary =
  'min-h-11 rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]';

const BADGE: Record<FeeStatus, string> = {
  paid: 'bg-leaf/15 text-leaf',
  due: 'bg-sand text-espresso/70',
  overdue: 'bg-wine/10 text-wine',
  none: 'bg-sand text-espresso/50',
};
const ORDER: Record<FeeStatus, number> = { overdue: 0, due: 1, paid: 2, none: 3 };

/**
 * Monthly fees, month by month: who has paid, who has not, and the plans.
 * Back office only — students never see any of this and nothing is charged
 * through the platform.
 */
export default async function FeesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; error?: string; saved?: string; plan?: string }>;
}) {
  const { month: monthParam, error, saved, plan: editPlan } = await searchParams;
  const { supabase, business } = await requireBusiness('classes');
  const lang = asLang(business.language);
  const t = getT(lang);
  const today = nowInTimezone(business.timezone).date;
  const { feeDueDay } = classSettingsOf(business);
  const currency = currencyOf(business);
  const money = (cents: number) => formatMoney(cents, currency, lang);

  const current = monthStart(today);
  const month = parseMonth(monthParam) ?? current;
  const back = `/classes/fees?month=${month.slice(0, 7)}`;

  const [{ data: studentRows }, { data: planRows }, { data: paymentRows }] = await Promise.all([
    supabase.from('class_students').select('*').order('name').returns<ClassStudent[]>(),
    supabase.from('class_plans').select('*').order('sort').order('price_cents').returns<ClassPlan[]>(),
    supabase.from('class_payments').select('*').eq('month', month).returns<ClassPayment[]>(),
  ]);
  const students = studentRows ?? [];
  const plans = planRows ?? [];
  const payments = paymentRows ?? [];
  const planById = new Map(plans.map((p) => [p.id, p]));
  const paymentOf = new Map(payments.map((p) => [p.student_id, p]));
  const totals = monthTotals(students, planById, payments, month, today, feeDueDay);

  const rows = students
    .map((s) => {
      const fee = feeOf(s, planById);
      const payment = paymentOf.get(s.id) ?? null;
      return { s, fee, payment, status: feeStatus(s, fee, month, !!payment, today, feeDueDay) };
    })
    .filter((r) => r.status !== 'none')
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.s.name.localeCompare(b.s.name));
  const withoutFee = students.filter((s) => s.active && feeOf(s, planById) == null).length;

  const [y, m] = month.split('-').map(Number);
  const monthLabel = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(LOCALE[lang], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const shortDay = (date: string) => {
    const [yy, mm, dd] = date.split('-').map(Number);
    return new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString(LOCALE[lang], {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  };
  const monthLink = (target: string, text: string, Icon: typeof ChevronLeft) => (
    <Link
      href={`/classes/fees?month=${target.slice(0, 7)}`}
      aria-label={text}
      className="flex h-11 w-11 items-center justify-center rounded-lg border border-linen bg-white text-espresso transition hover:border-caramel"
    >
      <Icon size={18} aria-hidden />
    </Link>
  );
  const editing = plans.find((p) => p.id === editPlan) ?? null;
  const studentsOn = (planId: string) => students.filter((s) => s.plan_id === planId && s.active).length;

  return (
    <div className="tf-rise">
      <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">{t('fee.title')}</h1>
      <p className="mt-1.5 flex items-start gap-1.5 text-sm text-espresso/60">
        <EyeOff size={15} aria-hidden className="mt-0.5 shrink-0" />
        {t('fee.subtitle')}
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-3 text-sm text-wine">{error}</p>
      )}
      {saved && !error && (
        <p role="status" className="mt-4 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf">{t('common.saved')}</p>
      )}

      <div className="mt-6 flex items-center gap-2">
        {monthLink(addMonths(month, -1), t('fee.prevMonth'), ChevronLeft)}
        <p className="min-w-0 flex-1 text-center font-serif text-lg font-semibold text-espresso first-letter:uppercase sm:flex-none sm:px-4">
          {monthLabel}
        </p>
        {monthLink(addMonths(month, 1), t('fee.nextMonth'), ChevronRight)}
        {month !== current && (
          <Link
            href="/classes/fees"
            className="ml-1 flex min-h-11 items-center rounded-lg bg-caramel px-4 text-sm font-semibold text-espresso transition hover:opacity-90"
          >
            {t('fee.thisMonth')}
          </Link>
        )}
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { k: t('fee.received'), v: money(totals.receivedCents), sub: t('fee.paidCount', { n: String(totals.paidCount), total: String(totals.members) }), tone: 'text-leaf' },
          { k: t('fee.outstanding'), v: money(totals.outstandingCents), sub: t('fee.expected', { amount: money(totals.expectedCents) }), tone: 'text-espresso' },
          { k: t('fee.overdue'), v: money(totals.overdueCents), sub: totals.overdueCount === 1 ? t('fee.overdueCount1') : t('fee.overdueCount', { n: String(totals.overdueCount) }), tone: totals.overdueCount ? 'text-wine' : 'text-espresso' },
        ].map((x) => (
          <div key={x.k} className={`${card} p-4`}>
            <dt className="text-xs font-medium text-espresso/60">{x.k}</dt>
            <dd className={`tabular mt-1 font-serif text-2xl font-semibold ${x.tone}`}>{x.v}</dd>
            <dd className="mt-0.5 text-xs text-espresso/60">{x.sub}</dd>
          </div>
        ))}
      </dl>

      {rows.length === 0 ? (
        <div className={`${card} mt-5 flex flex-col items-center gap-3 p-12 text-center text-sm text-espresso/60`}>
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
            <Wallet size={24} aria-hidden className="text-caramel" />
          </span>
          {t(plans.length ? 'fee.emptyMonth' : 'fee.emptyStart')}
        </div>
      ) : (
        <ul className={`${card} mt-5 divide-y divide-linen/60`}>
          {rows.map(({ s, fee, payment, status }) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5">
              <div className="min-w-0 flex-1 basis-48">
                <Link href={`/classes/students/${s.id}`} className="font-medium text-espresso hover:text-terracotta">
                  {s.name}
                </Link>
                <p className="mt-0.5 text-xs text-espresso/60">
                  {(s.plan_id && planById.get(s.plan_id)?.name) || t('fee.customFee')}
                  {' · '}
                  <span className="tabular">{money(payment ? payment.amount_cents : (fee ?? 0))}</span>
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${BADGE[status]}`}>
                {t(`fee.status.${status}` as TKey)}
              </span>
              {payment ? (
                <div className="flex items-center gap-3 text-xs text-espresso/70">
                  <span>
                    {shortDay(payment.paid_on)} · {t(`fee.method.${payment.method}` as TKey)}
                  </span>
                  <form action={undoPayment.bind(null, payment.id)}>
                    <input type="hidden" name="back" value={back} />
                    <button className="min-h-9 px-1 font-semibold text-wine transition hover:opacity-70">
                      {t('fee.undo')}
                    </button>
                  </form>
                </div>
              ) : (
                <form action={recordPayment.bind(null, s.id)} className="flex w-full items-center gap-2 sm:w-auto">
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="month" value={month.slice(0, 7)} />
                  <input type="hidden" name="amount" value={moneyInput(fee)} />
                  <select
                    name="method"
                    aria-label={t('fee.methodLabel')}
                    defaultValue="cash"
                    className={`${input} min-h-11 flex-1 sm:flex-none`}
                  >
                    {PAYMENT_METHODS.map((mth) => (
                      <option key={mth} value={mth}>{t(`fee.method.${mth}` as TKey)}</option>
                    ))}
                  </select>
                  <button className={primary}>{t('fee.markPaid')}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {withoutFee > 0 && (
        <p className="mt-3 text-xs text-espresso/60">
          {t('fee.withoutFee', { n: String(withoutFee) })}{' '}
          <Link href="/classes/students" className="font-semibold text-terracotta hover:underline">
            {t('nav.classes.students')}
          </Link>
        </p>
      )}

      <h2 className="mt-10 font-serif text-xl font-semibold text-espresso">{t('fee.plans.title')}</h2>
      <p className="mt-1 text-sm text-espresso/60">{t('fee.plans.subtitle')}</p>
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <ul className={`${card} divide-y divide-linen/60 self-start`}>
          {plans.length === 0 && <li className="px-5 py-6 text-sm text-espresso/60">{t('fee.plans.empty')}</li>}
          {plans.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <p className={`font-medium ${p.active ? 'text-espresso' : 'text-espresso/50 line-through'}`}>{p.name}</p>
                <p className="mt-0.5 text-xs text-espresso/60">
                  <span className="tabular">{money(p.price_cents)}</span> {t('fee.perMonth')} ·{' '}
                  {studentsOn(p.id) === 1 ? t('fee.plans.students1') : t('fee.plans.students', { n: String(studentsOn(p.id)) })}
                </p>
              </div>
              <Link
                href={`/classes/fees?month=${month.slice(0, 7)}&plan=${p.id}#plan-form`}
                className="flex min-h-9 items-center px-1 text-sm font-semibold text-terracotta hover:underline"
              >
                {t('fee.edit')}
              </Link>
            </li>
          ))}
        </ul>

        <div id="plan-form" className={`${card} scroll-mt-24 p-5`}>
          <h3 className="font-serif text-lg font-semibold text-espresso">
            {editing ? t('fee.plans.edit') : t('fee.plans.add')}
          </h3>
          <form action={savePlan} className="mt-3 space-y-3">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div>
              <label htmlFor="planName" className={label}>{t('fee.plans.name')}</label>
              <input
                id="planName"
                name="name"
                required
                maxLength={120}
                defaultValue={editing?.name ?? ''}
                placeholder={t('fee.plans.namePlaceholder')}
                className={`${input} mt-1 w-full`}
              />
            </div>
            <div>
              <label htmlFor="planPrice" className={label}>{t('fee.plans.price', { currency })}</label>
              <input
                id="planPrice"
                name="price"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                required
                defaultValue={editing ? moneyInput(editing.price_cents) : ''}
                className={`${input} mt-1 w-36`}
              />
            </div>
            {editing && (
              <label className="flex items-center gap-2.5 text-sm text-espresso">
                <input type="hidden" name="active" value="off" />
                <input type="checkbox" name="active" value="on" defaultChecked={editing.active} className="tf-switch" />
                {t('fee.plans.active')}
              </label>
            )}
            <button className={`${primary} w-full`}>{editing ? t('fee.save') : t('fee.plans.add')}</button>
          </form>
          {editing && (
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-linen pt-3">
              <Link href={back} className="text-sm font-medium text-espresso/60 hover:text-espresso">
                {t('fee.cancelEdit')}
              </Link>
              <form action={deletePlan.bind(null, editing.id)}>
                <button className="min-h-9 text-sm font-semibold text-wine transition hover:opacity-70">
                  {t('fee.plans.delete')}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
