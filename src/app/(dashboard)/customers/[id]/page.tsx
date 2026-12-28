import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Info, Mail, Phone } from 'lucide-react';
import CustomerMarks from '@/components/customer-marks';
import { eraseCustomer, saveCustomer } from '@/app/customers-actions';
import { UUID_RE } from '@/lib/appointments/data';
import { nowInTimezone } from '@/lib/availability';
import { loadBusiness } from '@/lib/business';
import { displayDate } from '@/lib/date-display';
import { asLang, getT, type TKey } from '@/lib/i18n';
import type { Customer, CustomerReservation, CustomerStats } from '@/lib/types';

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-base text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30 sm:text-sm';
const label = 'block text-sm font-medium text-espresso';
const card = 'rounded-2xl border border-linen bg-white shadow-card';
const hint = 'mt-1 text-xs text-espresso/60';

const LINK: Record<CustomerReservation['kind'], (id: string) => string> = {
  booking: (id) => `/bookings/${id}/edit`,
  appointment: (id) => `/agenda/${id}`,
  stay: (id) => `/stays/reservations/${id}`,
};

type State = 'upcoming' | 'visited' | 'noShow' | 'cancelled' | 'pending';

const STATE_CLS: Record<State, string> = {
  upcoming: 'bg-sand text-espresso/80',
  visited: 'bg-leaf/15 text-leaf',
  noShow: 'bg-wine/10 text-wine',
  cancelled: 'bg-sand text-espresso/50',
  pending: 'bg-caramel/25 text-espresso',
};

function stateOf(r: CustomerReservation, today: string): State {
  if (r.status === 'cancelled') return 'cancelled';
  if (r.no_show) return 'noShow';
  if (r.status === 'pending_payment') return 'pending';
  return r.date > today ? 'upcoming' : 'visited';
}

/**
 * One customer: how often they came, every reservation, the team's private
 * notes, and whether they may reserve online. Back office only.
 */
export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, business } = await loadBusiness();
  if (!business) notFound();
  const t = getT(asLang(business.language));
  const today = nowInTimezone(business.timezone).date;

  const { data: customer } = await supabase.from('customers').select('*').eq('id', id).maybeSingle<Customer>();
  if (!customer) notFound();

  const [{ data: stats }, { data: reservationRows }] = await Promise.all([
    supabase.from('customer_stats').select('*').eq('customer_id', id).maybeSingle<CustomerStats>(),
    supabase
      .from('customer_reservations')
      .select('*')
      .eq('customer_id', id)
      .order('date', { ascending: false })
      .limit(300)
      .returns<CustomerReservation[]>(),
  ]);
  const reservations = reservationRows ?? [];

  const levels = (['none', 'warn', 'blocked'] as const).map((level) => ({
    level,
    title: t(`cust.block.${level}` as TKey),
    text: t(`cust.block.${level}Hint` as TKey),
  }));

  return (
    <div className="tf-rise">
      <Link href="/customers" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-espresso/60 hover:text-espresso">
        <ArrowLeft size={15} aria-hidden />
        {t('cust.title')}
      </Link>

      <h1 className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">
        <span className="[overflow-wrap:anywhere]">{customer.name}</span>
        <CustomerMarks customer={customer} stats={stats} t={t} className="font-sans" />
      </h1>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-espresso/70">
        {customer.phone && (
          <a href={`tel:${customer.phone}`} className="flex min-h-9 items-center gap-1.5 hover:text-terracotta">
            <Phone size={14} aria-hidden />
            {customer.phone}
          </a>
        )}
        {customer.email && (
          <a href={`mailto:${customer.email}`} className="flex min-h-9 items-center gap-1.5 [overflow-wrap:anywhere] hover:text-terracotta">
            <Mail size={14} aria-hidden />
            {customer.email}
          </a>
        )}
        <span className="text-espresso/50">{t('cust.since', { date: displayDate(customer.created_at.slice(0, 10)) })}</span>
      </p>

      {error && <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-3 text-sm text-wine">{error}</p>}
      {saved && !error && (
        <p role="status" className="mt-4 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf">{t('common.saved')}</p>
      )}

      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { k: t('cust.col.visits'), v: stats?.visits ?? 0, bad: false },
          { k: t('cust.col.noShows'), v: stats?.no_shows ?? 0, bad: true },
          { k: t('cust.col.cancellations'), v: stats?.cancellations ?? 0, bad: false },
          { k: t('cust.col.upcoming'), v: stats?.upcoming ?? 0, bad: false },
        ].map((x) => (
          <div key={x.k} className={`${card} p-4`}>
            <dt className="text-xs font-medium text-espresso/60">{x.k}</dt>
            <dd className={`tabular mt-1 font-serif text-2xl font-semibold ${x.bad && x.v > 0 ? 'text-wine' : 'text-espresso'}`}>{x.v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className={card}>
          <div className="border-b border-linen px-5 py-3.5">
            <h2 className="font-serif text-lg font-semibold text-espresso">{t('cust.history')}</h2>
          </div>
          {reservations.length === 0 ? (
            <p className="px-5 py-6 text-sm text-espresso/60">{t('cust.history.empty')}</p>
          ) : (
            <ul className="divide-y divide-linen/60">
              {reservations.map((r) => {
                const state = stateOf(r, today);
                const what =
                  r.kind === 'appointment'
                    ? (r.label ?? t('cust.kind.appointment'))
                    : `${t(`cust.kind.${r.kind}` as TKey)} · ${t('cust.guestsN', { n: String(r.guests) })}`;
                return (
                  <li key={`${r.kind}-${r.id}`}>
                    <Link href={LINK[r.kind](r.id)} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 transition-colors hover:bg-sand/30">
                      <span className="tabular w-full font-medium text-espresso sm:w-44">
                        {displayDate(r.date)}
                        {r.end_date ? ` – ${displayDate(r.end_date)}` : r.time ? ` · ${r.time.slice(0, 5)}` : ''}
                      </span>
                      <span className="min-w-0 flex-1 text-sm text-espresso/70">{what}</span>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATE_CLS[state]}`}>
                        {t(`cust.state.${state}` as TKey)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="space-y-5">
          <section className={card}>
            <div className="border-b border-linen px-5 py-3.5">
              <h2 className="font-serif text-lg font-semibold text-espresso">{t('cust.details')}</h2>
              <p className="mt-0.5 flex items-start gap-1.5 text-xs text-espresso/60">
                <Info size={13} aria-hidden className="mt-0.5 shrink-0" />
                {t('cust.contactHint')}
              </p>
            </div>
            <form action={saveCustomer} className="space-y-4 p-5">
              <input type="hidden" name="id" value={customer.id} />
              <div>
                <label htmlFor="name" className={label}>{t('common.name')}</label>
                <input id="name" name="name" required maxLength={120} defaultValue={customer.name} autoComplete="off" className={input} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="phone" className={label}>{t('cust.phone')}</label>
                  <input id="phone" name="phone" type="tel" maxLength={40} defaultValue={customer.phone} autoComplete="off" className={input} />
                </div>
                <div>
                  <label htmlFor="email" className={label}>{t('cust.email')}</label>
                  <input id="email" name="email" type="email" maxLength={200} defaultValue={customer.email} autoComplete="off" className={input} />
                </div>
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-espresso">
                <input type="checkbox" name="vip" defaultChecked={customer.vip} className="h-5 w-5 accent-[var(--tf-caramel)]" />
                {t('cust.vip')}
              </label>
              <div>
                <label htmlFor="notes" className={label}>{t('cust.notes')}</label>
                <textarea id="notes" name="notes" rows={3} maxLength={2000} defaultValue={customer.notes ?? ''} className={input} />
                <p className={hint}>{t('cust.notesHint')}</p>
              </div>

              <fieldset>
                <legend className={label}>{t('cust.block.title')}</legend>
                <div className="mt-2 space-y-2">
                  {levels.map(({ level, title, text }) => (
                    <label
                      key={level}
                      className="flex cursor-pointer items-start gap-3 rounded-xl border border-linen p-3 transition has-[:checked]:border-espresso has-[:checked]:bg-sand/50"
                    >
                      <input
                        type="radio"
                        name="blockLevel"
                        value={level}
                        defaultChecked={customer.block_level === level}
                        className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--tf-espresso)]"
                      />
                      <span>
                        <span className={`block text-sm font-semibold ${level === 'blocked' ? 'text-wine' : 'text-espresso'}`}>{title}</span>
                        <span className="mt-0.5 block text-xs text-espresso/60">{text}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <label htmlFor="blockReason" className={label}>{t('cust.block.reason')}</label>
                <input id="blockReason" name="blockReason" maxLength={500} defaultValue={customer.block_reason ?? ''} autoComplete="off" className={input} />
              </div>

              <button className="min-h-11 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]">
                {t('common.save')}
              </button>
            </form>
          </section>

          <details className={`${card} group`}>
            <summary className="flex min-h-12 cursor-pointer list-none items-center px-5 text-sm font-semibold text-wine [&::-webkit-details-marker]:hidden">
              {t('cust.erase.title')}
            </summary>
            <form action={eraseCustomer} className="space-y-3 border-t border-linen p-5">
              <input type="hidden" name="id" value={customer.id} />
              <p className="text-sm text-espresso/70">{t('cust.erase.hint')}</p>
              <div>
                <label htmlFor="confirm" className={label}>{t('cust.erase.confirm')}</label>
                <input id="confirm" name="confirm" required autoComplete="off" className={input} />
              </div>
              <button className="min-h-11 w-full rounded-lg border border-wine px-4 py-2.5 text-sm font-semibold text-wine transition hover:bg-wine hover:text-cream">
                {t('cust.erase.button')}
              </button>
            </form>
          </details>
        </div>
      </div>
    </div>
  );
}
