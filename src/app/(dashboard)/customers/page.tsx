import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Mail, Phone, Search, Users } from 'lucide-react';
import CustomerMarks from '@/components/customer-marks';
import { loadBusiness } from '@/lib/business';
import { REGULAR_VISITS } from '@/lib/customers';
import { displayDate } from '@/lib/date-display';
import { asLang, getT } from '@/lib/i18n';
import type { Customer, CustomerStats } from '@/lib/types';

type Filter = 'regulars' | 'flagged' | undefined;

/**
 * Everyone who reserved with a phone number or an email: how often they came,
 * how often they did not, and whether the team marked them. There are no
 * customer accounts; a person is recognised by their email or phone.
 */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string; erased?: string }>;
}) {
  const { q, filter: rawFilter, erased } = await searchParams;
  const filter: Filter = rawFilter === 'regulars' || rawFilter === 'flagged' ? rawFilter : undefined;
  const { supabase, business } = await loadBusiness();
  if (!business) notFound();
  const t = getT(asLang(business.language));

  const [{ data: customerRows }, { data: statRows }] = await Promise.all([
    supabase.from('customers').select('*').order('name').limit(5000).returns<Customer[]>(),
    supabase.from('customer_stats').select('*').limit(5000).returns<CustomerStats[]>(),
  ]);
  const statsOf = new Map((statRows ?? []).map((s) => [s.customer_id, s]));
  const all = (customerRows ?? []).map((c) => ({ c, s: statsOf.get(c.id) ?? null }));
  const regulars = all.filter((r) => (r.s?.visits ?? 0) >= REGULAR_VISITS).length;
  const flagged = all.filter((r) => r.c.block_level !== 'none').length;

  const needle = (q ?? '').trim().toLowerCase();
  const digits = needle.replace(/\D/g, '');
  const rows = all
    .filter((r) =>
      filter === 'regulars' ? (r.s?.visits ?? 0) >= REGULAR_VISITS : filter === 'flagged' ? r.c.block_level !== 'none' : true
    )
    .filter(
      (r) =>
        !needle ||
        `${r.c.name} ${r.c.email} ${r.c.phone}`.toLowerCase().includes(needle) ||
        (digits.length >= 3 && r.c.phone.replace(/\D/g, '').includes(digits))
    );

  const href = (f: Filter) => {
    const params = new URLSearchParams();
    if (f) params.set('filter', f);
    if (needle) params.set('q', q!.trim());
    const qs = params.toString();
    return qs ? `/customers?${qs}` : '/customers';
  };

  return (
    <div className="tf-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">{t('cust.title')}</h1>
          <p className="mt-1.5 text-sm text-espresso/60">{t('cust.subtitle')}</p>
        </div>
        <form className="relative w-full sm:w-80">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-espresso/50" />
          {filter && <input type="hidden" name="filter" value={filter} />}
          <input
            type="search"
            name="q"
            defaultValue={q ?? ''}
            placeholder={t('cust.search')}
            aria-label={t('cust.search')}
            className="min-h-11 w-full rounded-lg border border-linen bg-white py-2 pl-9 pr-3 text-base text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30 sm:text-sm"
          />
        </form>
      </div>

      {erased && (
        <p role="status" className="mt-4 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf">{t('cust.erased')}</p>
      )}

      {all.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-linen bg-white p-14 text-center text-sm text-espresso/60 shadow-card">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
            <Users size={24} aria-hidden className="text-caramel" />
          </span>
          {t('cust.empty')}
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <p className="tabular mr-auto text-xs font-semibold uppercase tracking-wider text-espresso/60">
              {t('cust.total', { n: String(rows.length) })}
            </p>
            {[
              { f: undefined as Filter, text: t('cust.filter.all') },
              { f: 'regulars' as Filter, text: t('cust.filter.regulars', { n: String(regulars) }) },
              { f: 'flagged' as Filter, text: t('cust.filter.flagged', { n: String(flagged) }) },
            ].map(({ f, text }) => (
              <Link
                key={f ?? 'all'}
                href={href(f)}
                aria-current={filter === f ? 'true' : undefined}
                className={`flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold transition ${
                  filter === f ? 'border-espresso bg-espresso text-cream' : 'border-linen bg-white text-espresso hover:border-caramel'
                }`}
              >
                {text}
              </Link>
            ))}
          </div>

          {rows.length === 0 ? (
            <p className="mt-2 rounded-2xl border border-linen bg-white px-5 py-8 text-center text-sm text-espresso/60 shadow-card">
              {t('cust.none')}
            </p>
          ) : (
            <>
              {/* Phone: one card per customer. */}
              <ul className="mt-2 space-y-2 md:hidden">
                {rows.map(({ c, s }) => (
                  <li key={c.id}>
                    <Link
                      href={`/customers/${c.id}`}
                      className="block rounded-2xl border border-linen bg-white px-4 py-3.5 shadow-card transition active:scale-[0.995]"
                    >
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-espresso">
                        <span className="[overflow-wrap:anywhere]">{c.name}</span>
                        <CustomerMarks customer={c} stats={s} t={t} />
                      </p>
                      <p className="mt-0.5 text-xs text-espresso/60 [overflow-wrap:anywhere]">
                        {[c.phone, c.email].filter(Boolean).join(' · ')}
                      </p>
                      <p className="tabular mt-2 text-xs text-espresso/70">
                        <span className="font-semibold text-espresso">{s?.visits ?? 0}</span> {t('cust.col.visits').toLowerCase()}
                        {s?.last_visit ? ` · ${t('cust.col.last').toLowerCase()} ${displayDate(s.last_visit)}` : ''}
                        {s?.next_visit ? ` · ${t('cust.col.next').toLowerCase()} ${displayDate(s.next_visit)}` : ''}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="mt-2 hidden overflow-x-auto rounded-2xl border border-linen bg-white shadow-card md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-linen bg-sand/50 text-xs font-semibold uppercase tracking-wider text-espresso/70">
                    <tr>
                      <th scope="col" className="px-5 py-3">{t('common.name')}</th>
                      <th scope="col" className="px-3 py-3 text-right">{t('cust.col.visits')}</th>
                      <th scope="col" className="px-3 py-3 text-right">{t('cust.col.noShows')}</th>
                      <th scope="col" className="px-3 py-3 text-right">{t('cust.col.cancellations')}</th>
                      <th scope="col" className="px-3 py-3">{t('cust.col.last')}</th>
                      <th scope="col" className="px-5 py-3">{t('cust.col.next')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-linen/60">
                    {rows.map(({ c, s }) => (
                      <tr key={c.id} className="transition-colors hover:bg-sand/30">
                        <td className="px-5 py-3.5">
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-espresso">
                            <Link href={`/customers/${c.id}`} className="hover:text-terracotta hover:underline">
                              {c.name}
                            </Link>
                            <CustomerMarks customer={c} stats={s} t={t} />
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-espresso/60">
                            {c.phone && (
                              <a href={`tel:${c.phone}`} className="flex items-center gap-1 hover:text-terracotta">
                                <Phone size={12} aria-hidden />
                                {c.phone}
                              </a>
                            )}
                            {c.email && (
                              <a href={`mailto:${c.email}`} className="flex items-center gap-1 hover:text-terracotta">
                                <Mail size={12} aria-hidden />
                                {c.email}
                              </a>
                            )}
                          </p>
                        </td>
                        <td className="tabular px-3 py-3.5 text-right font-semibold text-espresso">{s?.visits ?? 0}</td>
                        <td className={`tabular px-3 py-3.5 text-right ${s?.no_shows ? 'font-semibold text-wine' : 'text-espresso/50'}`}>
                          {s?.no_shows ?? 0}
                        </td>
                        <td className="tabular px-3 py-3.5 text-right text-espresso/70">{s?.cancellations ?? 0}</td>
                        <td className="tabular px-3 py-3.5 text-espresso/70">{s?.last_visit ? displayDate(s.last_visit) : '—'}</td>
                        <td className="tabular px-5 py-3.5 text-espresso/70">{s?.next_visit ? displayDate(s.next_visit) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
