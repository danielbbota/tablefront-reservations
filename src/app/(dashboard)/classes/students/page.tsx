import Link from 'next/link';
import { Mail, Phone, Search, UserPlus, Users } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import { saveStudent } from '@/app/classes-fees-actions';
import { nowInTimezone } from '@/lib/availability';
import { feeOf, monthStart, overdueMonths, paidMonthsByStudent, feeStatus } from '@/lib/classes/fees';
import { aggregateStudents } from '@/lib/classes/logic';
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

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30';
const label = 'block text-sm font-medium text-espresso';
const optional = 'font-normal text-espresso/50';

/**
 * Everyone who ever booked a class, plus the students the studio added by
 * hand. There are no student accounts: a person is recognised by the email
 * (or phone number) they book with. The fee column is for the studio only.
 */
export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; add?: string; error?: string; deleted?: string; filter?: string }>;
}) {
  const { q, add, error, deleted, filter } = await searchParams;
  const { supabase, business } = await requireBusiness('classes');
  const lang = asLang(business.language);
  const t = getT(lang);
  const today = nowInTimezone(business.timezone).date;
  const { feeDueDay } = classSettingsOf(business);
  const money = (cents: number) => formatMoney(cents, currencyOf(business), lang);

  const [{ data: studentRows }, { data: planRows }, { data: paymentRows }, { data: bookings }, { data: sessions }] =
    await Promise.all([
      supabase.from('class_students').select('*').order('name').returns<ClassStudent[]>(),
      supabase.from('class_plans').select('*').order('sort').order('price_cents').returns<ClassPlan[]>(),
      supabase.from('class_payments').select('student_id, month').returns<Pick<ClassPayment, 'student_id' | 'month'>[]>(),
      supabase
        .from('class_bookings')
        .select('session_id, guest_name, guest_email, guest_phone, status, attendance, created_at')
        .order('created_at', { ascending: false })
        .limit(5000)
        .returns<
          Pick<
            ClassBooking,
            'session_id' | 'guest_name' | 'guest_email' | 'guest_phone' | 'status' | 'attendance' | 'created_at'
          >[]
        >(),
      supabase.from('class_sessions').select('id, date, status').returns<Pick<ClassSession, 'id' | 'date' | 'status'>[]>(),
    ]);

  const plans = planRows ?? [];
  const planById = new Map(plans.map((p) => [p.id, p]));
  const paid = paidMonthsByStudent(paymentRows ?? []);
  const history = new Map(aggregateStudents(bookings ?? [], sessions ?? [], today).map((s) => [s.key, s]));
  const current = monthStart(today);

  const all = (studentRows ?? []).map((s) => {
    const fee = feeOf(s, planById);
    const months = paid.get(s.id) ?? new Set<string>();
    const overdue = overdueMonths(s, fee, months, today, feeDueDay);
    return {
      s,
      fee,
      overdue,
      status: overdue.length ? ('overdue' as const) : feeStatus(s, fee, current, months.has(current), today, feeDueDay),
      h: (s.match_key && history.get(s.match_key)) || null,
    };
  });
  const needle = (q ?? '').trim().toLowerCase();
  const students = all
    .filter((r) => (filter === 'overdue' ? r.status === 'overdue' : true))
    .filter((r) => !needle || `${r.s.name} ${r.s.email} ${r.s.phone}`.toLowerCase().includes(needle));
  const overdueCount = all.filter((r) => r.status === 'overdue').length;

  const day = (date: string | null | undefined) => {
    if (!date) return '—';
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  };

  const feeCell = (r: (typeof all)[number]) => {
    if (r.fee == null) return <span className="text-espresso/50">{t('fee.none')}</span>;
    const badge =
      r.status === 'overdue'
        ? { text: r.overdue.length > 1 ? t('fee.overdueN', { n: String(r.overdue.length) }) : t('fee.status.overdue'), cls: 'bg-wine/10 text-wine' }
        : r.status === 'paid'
          ? { text: t('fee.status.paid'), cls: 'bg-leaf/15 text-leaf' }
          : r.status === 'due'
            ? { text: t('fee.status.due'), cls: 'bg-sand text-espresso/70' }
            : null;
    return (
      <>
        <span className="tabular block font-medium text-espresso">{money(r.fee)}</span>
        {badge && (
          <span className={`mt-1 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>
            {badge.text}
          </span>
        )}
      </>
    );
  };

  return (
    <div className="tf-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">
            {t('cls.students.title')}
          </h1>
          <p className="mt-1.5 text-sm text-espresso/60">{t('cls.students.subtitle')}</p>
        </div>
        <form className="relative w-full sm:w-72">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-espresso/50" />
          {filter === 'overdue' && <input type="hidden" name="filter" value="overdue" />}
          <input
            type="search"
            name="q"
            defaultValue={q ?? ''}
            placeholder={t('cls.students.search')}
            aria-label={t('cls.students.search')}
            className="min-h-11 w-full rounded-lg border border-linen bg-white py-2 pl-9 pr-3 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30"
          />
        </form>
      </div>

      {error && <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-3 text-sm text-wine">{error}</p>}
      {deleted && !error && (
        <p role="status" className="mt-4 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf">{t('fee.student.deleted')}</p>
      )}

      <details open={!!add || !!error} className="group mt-5 rounded-2xl border border-linen bg-white shadow-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-5 text-sm font-semibold text-espresso [&::-webkit-details-marker]:hidden">
          <UserPlus size={16} aria-hidden className="text-caramel" />
          {t('fee.student.add')}
        </summary>
        <form action={saveStudent} className="grid gap-3 border-t border-linen p-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="newName" className={label}>{t('common.name')}</label>
            <input id="newName" name="name" required maxLength={120} autoComplete="off" className={input} />
          </div>
          <div>
            <label htmlFor="newPhone" className={label}>
              {t('fee.student.phone')} <span className={optional}>{t('fee.optional')}</span>
            </label>
            <input id="newPhone" name="phone" type="tel" maxLength={40} autoComplete="off" className={input} />
          </div>
          <div>
            <label htmlFor="newEmail" className={label}>
              {t('fee.student.email')} <span className={optional}>{t('fee.optional')}</span>
            </label>
            <input id="newEmail" name="email" type="email" maxLength={200} autoComplete="off" className={input} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="newPlan" className={label}>{t('fee.student.plan')}</label>
            <select id="newPlan" name="planId" defaultValue="" className={input}>
              <option value="">{t('fee.none')}</option>
              {plans.filter((p) => p.active).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {money(p.price_cents)}
                </option>
              ))}
            </select>
            {plans.length === 0 && (
              <p className="mt-1 text-xs text-espresso/60">
                {t('fee.student.noPlans')}{' '}
                <Link href="/classes/fees#plan-form" className="font-semibold text-terracotta hover:underline">
                  {t('nav.classes.fees')}
                </Link>
              </p>
            )}
          </div>
          <button className="min-h-11 rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99] sm:col-span-2">
            {t('fee.student.add')}
          </button>
        </form>
      </details>

      {all.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-linen bg-white p-14 text-center text-sm text-espresso/60 shadow-card">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
            <Users size={24} aria-hidden className="text-caramel" />
          </span>
          {t('cls.students.empty')}
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <p className="tabular mr-auto text-xs font-semibold uppercase tracking-wider text-espresso/60">
              {t('cls.students.total', { n: String(students.length) })}
            </p>
            {[
              { href: '/classes/students', text: t('fee.filter.all'), on: filter !== 'overdue' },
              { href: '/classes/students?filter=overdue', text: t('fee.filter.overdue', { n: String(overdueCount) }), on: filter === 'overdue' },
            ].map((f) => (
              <Link
                key={f.href}
                href={f.href}
                aria-current={f.on ? 'true' : undefined}
                className={`flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold transition ${
                  f.on ? 'border-espresso bg-espresso text-cream' : 'border-linen bg-white text-espresso hover:border-caramel'
                }`}
              >
                {f.text}
              </Link>
            ))}
          </div>
          {/* Phones: one card per student, nothing to scroll sideways. */}
          <ul className="mt-2 space-y-3 md:hidden">
            {students.length === 0 && (
              <li className="rounded-2xl border border-linen bg-white px-4 py-8 text-center text-sm text-espresso/60 shadow-card">
                {t('fee.filter.none')}
              </li>
            )}
            {students.map(({ s, h, ...r }) => (
              <li key={s.id} className={`rounded-2xl border border-linen bg-white p-4 shadow-card ${s.active ? '' : 'opacity-60'}`}>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 text-base font-semibold text-espresso">
                    <Link href={`/classes/students/${s.id}`} className="[overflow-wrap:anywhere]">
                      {s.name}
                    </Link>
                    {h && h.attended === 0 && (
                      <span className="ml-2 rounded-md bg-leaf/15 px-1.5 py-0.5 text-xs font-semibold text-leaf">{t('cls.new')}</span>
                    )}
                    {!s.active && (
                      <span className="ml-2 rounded-md bg-sand px-1.5 py-0.5 text-xs font-semibold text-espresso/70">
                        {t('fee.student.inactive')}
                      </span>
                    )}
                  </p>
                  <div className="flex-none text-right text-sm">{feeCell({ s, h, ...r })}</div>
                </div>
                {s.phone && (
                  <a href={`tel:${s.phone}`} className="mt-1 flex min-h-8 items-center gap-1.5 text-sm text-espresso/70">
                    <Phone size={13} aria-hidden className="flex-none text-espresso/40" />
                    {s.phone}
                  </a>
                )}
                <dl className="mt-2 grid grid-cols-3 gap-2 border-t border-linen/70 pt-2.5 text-center">
                  {[
                    { k: t('cls.students.attended'), v: h?.attended ?? 0, bad: false },
                    { k: t('cls.students.noShows'), v: h?.noShows ?? 0, bad: !!h?.noShows },
                    { k: t('cls.students.upcoming'), v: h?.upcoming ?? 0, bad: false },
                  ].map((x) => (
                    <div key={x.k}>
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-espresso/55">{x.k}</dt>
                      <dd className={`tabular mt-0.5 text-base font-semibold ${x.bad ? 'text-wine' : 'text-espresso'}`}>{x.v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="tabular mt-2 text-xs text-espresso/60">
                  {t('cls.students.last')}: {day(h?.lastDate)} · {t('cls.students.next')}: {day(h?.nextDate)}
                </p>
              </li>
            ))}
          </ul>

          <div className="mt-2 hidden overflow-x-auto rounded-2xl border border-linen bg-white shadow-card md:block">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-linen bg-sand/50 text-xs font-semibold uppercase tracking-wider text-espresso/70">
                <tr>
                  <th scope="col" className="px-5 py-3">{t('common.name')}</th>
                  <th scope="col" className="px-3 py-3">{t('fee.column')}</th>
                  <th scope="col" className="px-3 py-3 text-right">{t('cls.students.attended')}</th>
                  <th scope="col" className="px-3 py-3 text-right">{t('cls.students.noShows')}</th>
                  <th scope="col" className="px-3 py-3 text-right">{t('cls.students.upcoming')}</th>
                  <th scope="col" className="px-3 py-3">{t('cls.students.last')}</th>
                  <th scope="col" className="px-5 py-3">{t('cls.students.next')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linen/60">
                {students.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-espresso/60">{t('fee.filter.none')}</td>
                  </tr>
                )}
                {students.map(({ s, h, ...r }) => (
                  <tr key={s.id} className={`transition-colors hover:bg-sand/30 ${s.active ? '' : 'opacity-60'}`}>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-espresso">
                        <Link href={`/classes/students/${s.id}`} className="hover:text-terracotta hover:underline">
                          {s.name}
                        </Link>
                        {h && h.attended === 0 && (
                          <span className="ml-2 rounded-md bg-leaf/15 px-1.5 py-0.5 text-xs font-semibold text-leaf">
                            {t('cls.new')}
                          </span>
                        )}
                        {!s.active && (
                          <span className="ml-2 rounded-md bg-sand px-1.5 py-0.5 text-xs font-semibold text-espresso/70">
                            {t('fee.student.inactive')}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-espresso/60">
                        {s.phone && (
                          <a href={`tel:${s.phone}`} className="flex items-center gap-1 hover:text-terracotta">
                            <Phone size={12} aria-hidden />
                            {s.phone}
                          </a>
                        )}
                        {s.email && (
                          <a href={`mailto:${s.email}`} className="flex items-center gap-1 hover:text-terracotta">
                            <Mail size={12} aria-hidden />
                            {s.email}
                          </a>
                        )}
                      </p>
                    </td>
                    <td className="px-3 py-3.5">{feeCell({ s, h, ...r })}</td>
                    <td className="tabular px-3 py-3.5 text-right font-semibold text-espresso">{h?.attended ?? 0}</td>
                    <td className={`tabular px-3 py-3.5 text-right ${h?.noShows ? 'font-semibold text-wine' : 'text-espresso/50'}`}>
                      {h?.noShows ?? 0}
                    </td>
                    <td className="tabular px-3 py-3.5 text-right text-espresso">{h?.upcoming ?? 0}</td>
                    <td className="tabular px-3 py-3.5 text-espresso/70">{day(h?.lastDate)}</td>
                    <td className="tabular px-5 py-3.5 text-espresso/70">{day(h?.nextDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
