import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, CalendarCheck, EyeOff, Mail, Phone, Repeat } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import {
  addEnrollment,
  deleteStudent,
  recordPayment,
  removeEnrollment,
  saveStudent,
  undoPayment,
} from '@/app/classes-fees-actions';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { UUID_RE } from '@/lib/appointments/data';
import {
  addMonths,
  feeOf,
  feeStatus,
  monthStart,
  PAYMENT_METHODS,
  type FeeStatus,
} from '@/lib/classes/fees';
import { studentKey } from '@/lib/classes/logic';
import { asLang, getT, LOCALE, type TKey } from '@/lib/i18n';
import { formatMoney, moneyInput } from '@/lib/money';
import {
  classSettingsOf,
  currencyOf,
  type ClassBooking,
  type ClassEnrollment,
  type ClassPayment,
  type ClassPlan,
  type ClassSchedule,
  type ClassSession,
  type ClassStudent,
  type ClassType,
  type Staff,
} from '@/lib/types';
import DateField from '@/app/(dashboard)/date-field';

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30';
const label = 'block text-sm font-medium text-espresso';
const card = 'rounded-2xl border border-linen bg-white shadow-card';
const primary =
  'min-h-11 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]';
const optional = 'font-normal text-espresso/50';
const hint = 'mt-1 text-xs text-espresso/60';

const BADGE: Record<FeeStatus, string> = {
  paid: 'bg-leaf/15 text-leaf',
  due: 'bg-sand text-espresso/70',
  overdue: 'bg-wine/10 text-wine',
  none: 'bg-sand text-espresso/50',
};

/** Monday first, the way a timetable is read. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/**
 * One student: contact, monthly fee, payments month by month, fixed weekly
 * places and their classes. Back office only.
 */
export default async function StudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, business } = await requireBusiness('classes');
  const lang = asLang(business.language);
  const t = getT(lang);
  const today = nowInTimezone(business.timezone).date;
  const { feeDueDay } = classSettingsOf(business);
  const currency = currencyOf(business);
  const money = (cents: number) => formatMoney(cents, currency, lang);

  const { data: student } = await supabase.from('class_students').select('*').eq('id', id).maybeSingle<ClassStudent>();
  if (!student) notFound();

  const [{ data: planRows }, { data: paymentRows }, { data: enrollmentRows }, { data: scheduleRows }, { data: typeRows }, { data: staffRows }] =
    await Promise.all([
      supabase.from('class_plans').select('*').order('sort').order('price_cents').returns<ClassPlan[]>(),
      supabase.from('class_payments').select('*').eq('student_id', id).order('month', { ascending: false }).returns<ClassPayment[]>(),
      supabase.from('class_enrollments').select('*').eq('student_id', id).returns<ClassEnrollment[]>(),
      supabase.from('class_schedules').select('*').eq('active', true).order('start_time').returns<ClassSchedule[]>(),
      supabase.from('class_types').select('id, name, color').returns<Pick<ClassType, 'id' | 'name' | 'color'>[]>(),
      supabase.from('staff').select('id, name').returns<Pick<Staff, 'id' | 'name'>[]>(),
    ]);
  const plans = planRows ?? [];
  const payments = paymentRows ?? [];
  const enrollments = enrollmentRows ?? [];
  const schedules = scheduleRows ?? [];
  const planById = new Map(plans.map((p) => [p.id, p]));
  const typeById = new Map((typeRows ?? []).map((c) => [c.id, c]));
  const staffName = new Map((staffRows ?? []).map((s) => [s.id, s.name]));
  const scheduleById = new Map(schedules.map((s) => [s.id, s]));

  // Their classes: bookings made with the same email (or, without one, phone).
  type Mine = Pick<ClassBooking, 'id' | 'session_id' | 'status' | 'attendance' | 'guest_email' | 'guest_phone' | 'enrollment_id'>;
  const bookingQuery = supabase
    .from('class_bookings')
    .select('id, session_id, status, attendance, guest_email, guest_phone, enrollment_id')
    .order('created_at', { ascending: false });
  const { data: candidates } = !student.match_key
    ? { data: [] as Mine[] }
    : student.email
      ? await bookingQuery.ilike('guest_email', student.email).limit(500).returns<Mine[]>()
      : // Phone numbers are typed in many shapes: compare their digits, not the text.
        await bookingQuery.eq('guest_email', '').limit(3000).returns<Mine[]>();
  const bookingRows = (candidates ?? []).filter((b) => studentKey(b) === student.match_key);
  const bookings = bookingRows.filter((b) => b.status === 'confirmed');
  const { data: sessionRows } = bookings.length
    ? await supabase
        .from('class_sessions')
        .select('*')
        .in('id', bookings.map((b) => b.session_id))
        .returns<ClassSession[]>()
    : { data: [] };
  const sessionById = new Map((sessionRows ?? []).filter((s) => s.status === 'scheduled').map((s) => [s.id, s]));
  const mine = bookings
    .map((b) => ({ b, s: sessionById.get(b.session_id) }))
    .filter((x): x is { b: (typeof bookings)[number]; s: ClassSession } => !!x.s);
  const upcoming = mine.filter((x) => x.s.date >= today).sort((a, b) => (a.s.date + a.s.start_time).localeCompare(b.s.date + b.s.start_time));
  const past = mine.filter((x) => x.s.date < today);
  const attended = past.filter((x) => x.b.attendance !== 'no_show').length;
  const noShows = past.length - attended;

  // Months to show: from the month they joined (at most a year back) to now,
  // plus any other month that has a payment.
  const fee = feeOf(student, planById);
  const current = monthStart(today);
  const paymentOf = new Map(payments.map((p) => [p.month, p]));
  const first = student.member_since ? monthStart(student.member_since) : current;
  const months = new Set<string>(payments.map((p) => p.month));
  for (let mth = current; mth >= first && mth > addMonths(current, -12); mth = addMonths(mth, -1)) months.add(mth);
  const monthRows = [...months]
    .sort((a, b) => b.localeCompare(a))
    .map((mth) => {
      const payment = paymentOf.get(mth) ?? null;
      return { month: mth, payment, status: feeStatus(student, fee, mth, !!payment, today, feeDueDay) };
    })
    .filter((r) => r.status !== 'none');
  const overdue = monthRows.filter((r) => r.status === 'overdue').length;

  const monthLabel = (mth: string) => {
    const [y, m] = mth.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(LOCALE[lang], { month: 'long', year: 'numeric', timeZone: 'UTC' });
  };
  const dayLabel = (date: string, withWeekday = false) => {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
      ...(withWeekday ? { weekday: 'short' as const } : {}),
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  };
  const slotLabel = (s: ClassSchedule) =>
    `${t(`days.${s.day_of_week}` as TKey)} · ${normalizeSlot(s.start_time)} · ${typeById.get(s.class_type_id)?.name ?? ''}${
      s.staff_id && staffName.get(s.staff_id) ? ` · ${staffName.get(s.staff_id)}` : ''
    }`;
  const bySlot = (a: ClassSchedule, b: ClassSchedule) =>
    WEEK_ORDER.indexOf(a.day_of_week) - WEEK_ORDER.indexOf(b.day_of_week) || a.start_time.localeCompare(b.start_time);
  const enrolledIds = new Set(enrollments.map((e) => e.schedule_id));
  const freeSlots = schedules.filter((s) => !enrolledIds.has(s.id)).sort(bySlot);
  const back = `/classes/students/${student.id}`;

  return (
    <div className="tf-rise">
      <Link
        href="/classes/students"
        className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-espresso/60 transition hover:text-espresso"
      >
        <ArrowLeft size={15} aria-hidden />
        {t('nav.classes.students')}
      </Link>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">{student.name}</h1>
        {overdue > 0 && (
          <span className="rounded-full bg-wine/10 px-2.5 py-1 text-xs font-semibold text-wine">
            {overdue > 1 ? t('fee.overdueN', { n: String(overdue) }) : t('fee.status.overdue')}
          </span>
        )}
        {!student.active && (
          <span className="rounded-full bg-sand px-2.5 py-1 text-xs font-semibold text-espresso/70">
            {t('fee.student.inactive')}
          </span>
        )}
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-espresso/70">
        {student.phone && (
          <a href={`tel:${student.phone}`} className="flex items-center gap-1.5 hover:text-terracotta">
            <Phone size={14} aria-hidden />
            {student.phone}
          </a>
        )}
        {student.email && (
          <a href={`mailto:${student.email}`} className="flex items-center gap-1.5 hover:text-terracotta">
            <Mail size={14} aria-hidden />
            {student.email}
          </a>
        )}
      </p>

      {error && <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-3 text-sm text-wine">{error}</p>}
      {saved && !error && (
        <p role="status" className="mt-4 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf">{t('common.saved')}</p>
      )}

      <dl className="mt-5 grid grid-cols-3 gap-3">
        {[
          { k: t('cls.students.attended'), v: attended },
          { k: t('cls.students.noShows'), v: noShows },
          { k: t('cls.students.upcoming'), v: upcoming.length },
        ].map((x) => (
          <div key={x.k} className={`${card} p-4`}>
            <dt className="text-xs font-medium text-espresso/60">{x.k}</dt>
            <dd className="tabular mt-1 font-serif text-2xl font-semibold text-espresso">{x.v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          {/* Payments */}
          <section className={card}>
            <div className="border-b border-linen px-5 py-3.5">
              <h2 className="font-serif text-lg font-semibold text-espresso">{t('fee.payments.title')}</h2>
              <p className="mt-0.5 flex items-start gap-1.5 text-xs text-espresso/60">
                <EyeOff size={13} aria-hidden className="mt-0.5 shrink-0" />
                {t('fee.payments.private')}
              </p>
            </div>
            {fee == null && payments.length === 0 ? (
              <p className="px-5 py-6 text-sm text-espresso/60">{t('fee.payments.noFee')}</p>
            ) : monthRows.length === 0 ? (
              <p className="px-5 py-6 text-sm text-espresso/60">{t('fee.payments.nothing')}</p>
            ) : (
              <ul className="divide-y divide-linen/60">
                {monthRows.map(({ month, payment, status }) => (
                  <li key={month} className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <p className="min-w-0 flex-1 font-medium text-espresso first-letter:uppercase">{monthLabel(month)}</p>
                      <span className="tabular text-sm text-espresso/70">{money(payment ? payment.amount_cents : (fee ?? 0))}</span>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${BADGE[status]}`}>
                        {t(`fee.status.${status}` as TKey)}
                      </span>
                    </div>
                    {payment ? (
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-espresso/60">
                        <span>
                          {t('fee.paidOn', { date: dayLabel(payment.paid_on) })} · {t(`fee.method.${payment.method}` as TKey)}
                          {payment.note ? ` · ${payment.note}` : ''}
                        </span>
                        <form action={undoPayment.bind(null, payment.id)}>
                          <input type="hidden" name="back" value={back} />
                          <button className="min-h-9 font-semibold text-wine transition hover:opacity-70">{t('fee.undo')}</button>
                        </form>
                      </div>
                    ) : (
                      <details className="mt-1">
                        <summary className="inline-flex min-h-9 cursor-pointer list-none items-center text-sm font-semibold text-terracotta hover:underline [&::-webkit-details-marker]:hidden">
                          {t('fee.markPaid')}
                        </summary>
                        <form action={recordPayment.bind(null, student.id)} className="mt-2 grid grid-cols-2 gap-3 rounded-xl bg-sand/50 p-3">
                          <input type="hidden" name="back" value={back} />
                          <input type="hidden" name="month" value={month.slice(0, 7)} />
                          <div>
                            <label htmlFor={`amount-${month}`} className={label}>{t('fee.amount', { currency })}</label>
                            <input
                              id={`amount-${month}`}
                              name="amount"
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="0.01"
                              required
                              defaultValue={moneyInput(fee)}
                              className={input}
                            />
                          </div>
                          <div>
                            <label htmlFor={`paidOn-${month}`} className={label}>{t('fee.paidDate')}</label>
                            <DateField id={`paidOn-${month}`} name="paidOn"  required max={today} defaultValue={today} className={input} />
                          </div>
                          <div>
                            <label htmlFor={`method-${month}`} className={label}>{t('fee.methodLabel')}</label>
                            <select id={`method-${month}`} name="method" defaultValue="cash" className={input}>
                              {PAYMENT_METHODS.map((mth) => (
                                <option key={mth} value={mth}>{t(`fee.method.${mth}` as TKey)}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label htmlFor={`note-${month}`} className={label}>
                              {t('fee.note')} <span className={optional}>{t('fee.optional')}</span>
                            </label>
                            <input id={`note-${month}`} name="note" maxLength={300} className={input} />
                          </div>
                          <button className={`${primary} col-span-2`}>{t('fee.markPaid')}</button>
                        </form>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Fixed weekly places */}
          <section className={card}>
            <div className="border-b border-linen px-5 py-3.5">
              <h2 className="flex items-center gap-2 font-serif text-lg font-semibold text-espresso">
                <Repeat size={16} aria-hidden className="text-caramel" />
                {t('fee.fixed.title')}
              </h2>
              <p className="mt-0.5 text-xs text-espresso/60">{t('fee.fixed.subtitle')}</p>
            </div>
            {enrollments.length > 0 && (
              <ul className="divide-y divide-linen/60">
                {enrollments
                  .map((e) => ({ e, s: scheduleById.get(e.schedule_id) }))
                  .filter((x): x is { e: ClassEnrollment; s: ClassSchedule } => !!x.s)
                  .sort((a, b) => bySlot(a.s, b.s))
                  .map(({ e, s }) => (
                    <li key={e.id} className="flex items-center gap-3 px-5 py-3">
                      <span
                        aria-hidden
                        className="h-8 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: typeById.get(s.class_type_id)?.color ?? '#c9954a' }}
                      />
                      <p className="min-w-0 flex-1 text-sm text-espresso">{slotLabel(s)}</p>
                      <form action={removeEnrollment.bind(null, e.id, student.id)}>
                        <button className="min-h-9 px-1 text-xs font-semibold text-wine transition hover:opacity-70">
                          {t('cls.session.remove')}
                        </button>
                      </form>
                    </li>
                  ))}
              </ul>
            )}
            {!student.match_key ? (
              <p className="px-5 py-4 text-sm text-espresso/60">{t('fee.fixed.needContact')}</p>
            ) : freeSlots.length === 0 ? (
              <p className="px-5 py-4 text-sm text-espresso/60">{t('fee.fixed.noSlots')}</p>
            ) : (
              <form action={addEnrollment.bind(null, student.id)} className="flex flex-wrap items-end gap-2 border-t border-linen p-5">
                <div className="min-w-0 flex-1 basis-56">
                  <label htmlFor="scheduleId" className={label}>{t('fee.fixed.add')}</label>
                  <select id="scheduleId" name="scheduleId" required defaultValue="" className={input}>
                    <option value="" disabled>{t('fee.fixed.choose')}</option>
                    {freeSlots.map((s) => (
                      <option key={s.id} value={s.id}>{slotLabel(s)}</option>
                    ))}
                  </select>
                </div>
                <button className="min-h-11 rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta">
                  {t('fee.fixed.addBtn')}
                </button>
              </form>
            )}
          </section>

          {/* Upcoming classes */}
          <section className={card}>
            <h2 className="flex items-center gap-2 border-b border-linen px-5 py-3.5 font-serif text-lg font-semibold text-espresso">
              <CalendarCheck size={16} aria-hidden className="text-caramel" />
              {t('fee.upcoming.title')}
            </h2>
            {upcoming.length === 0 ? (
              <p className="px-5 py-6 text-sm text-espresso/60">{t('fee.upcoming.none')}</p>
            ) : (
              <ul className="divide-y divide-linen/60">
                {upcoming.slice(0, 8).map(({ b, s }) => (
                  <li key={b.id}>
                    <Link href={`/classes/${s.id}`} className="flex items-center gap-3 px-5 py-3 text-sm transition hover:bg-sand/30">
                      <span className="tabular w-28 shrink-0 text-espresso/70 first-letter:uppercase">{dayLabel(s.date, true)}</span>
                      <span className="tabular w-12 shrink-0 font-semibold text-espresso">{normalizeSlot(s.start_time)}</span>
                      <span className="min-w-0 flex-1 truncate text-espresso">{s.class_name}</span>
                      {b.enrollment_id && <Repeat size={13} aria-label={t('fee.fixed.title')} className="shrink-0 text-espresso/40" />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Details + fee */}
        <section className={`${card} self-start p-5`}>
          <h2 className="font-serif text-lg font-semibold text-espresso">{t('fee.student.details')}</h2>
          <form action={saveStudent} className="mt-3 space-y-3">
            <input type="hidden" name="id" value={student.id} />
            <div>
              <label htmlFor="name" className={label}>{t('common.name')}</label>
              <input id="name" name="name" required maxLength={120} defaultValue={student.name} className={input} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="phone" className={label}>{t('fee.student.phone')}</label>
                <input id="phone" name="phone" type="tel" maxLength={40} defaultValue={student.phone} className={input} />
              </div>
              <div>
                <label htmlFor="email" className={label}>{t('fee.student.email')}</label>
                <input id="email" name="email" type="email" maxLength={200} defaultValue={student.email} className={input} />
              </div>
            </div>
            <p className={hint}>{t('fee.student.contactHint')}</p>

            <div className="border-t border-linen pt-3">
              <label htmlFor="planId" className={label}>{t('fee.student.plan')}</label>
              <select id="planId" name="planId" defaultValue={student.plan_id ?? ''} className={input}>
                <option value="">{t('fee.none')}</option>
                {plans
                  .filter((p) => p.active || p.id === student.plan_id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {money(p.price_cents)}
                    </option>
                  ))}
              </select>
              {plans.length === 0 && (
                <p className={hint}>
                  {t('fee.student.noPlans')}{' '}
                  <Link href="/classes/fees#plan-form" className="font-semibold text-terracotta hover:underline">
                    {t('nav.classes.fees')}
                  </Link>
                </p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="fee" className={label}>
                  {t('fee.student.custom', { currency })} <span className={optional}>{t('fee.optional')}</span>
                </label>
                <input
                  id="fee"
                  name="fee"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  defaultValue={student.fee_cents != null ? moneyInput(student.fee_cents) : ''}
                  className={input}
                />
              </div>
              <div>
                <label htmlFor="memberSince" className={label}>{t('fee.student.since')}</label>
                <DateField id="memberSince" name="memberSince"  defaultValue={student.member_since ?? ''} className={input} />
              </div>
            </div>
            <p className={hint}>{t('fee.student.customHint')}</p>

            <div className="border-t border-linen pt-3">
              <label htmlFor="notes" className={label}>
                {t('fee.student.notes')} <span className={optional}>{t('fee.optional')}</span>
              </label>
              <textarea id="notes" name="notes" rows={3} maxLength={2000} defaultValue={student.notes ?? ''} className={input} />
            </div>
            <label className="flex items-center gap-2.5 text-sm text-espresso">
              <input type="hidden" name="active" value="off" />
              <input type="checkbox" name="active" value="on" defaultChecked={student.active} className="tf-switch" />
              {t('fee.student.active')}
            </label>
            <p className={hint}>{t('fee.student.activeHint')}</p>
            <button className={primary}>{t('fee.save')}</button>
          </form>

          <form action={deleteStudent.bind(null, student.id)} className="mt-4 border-t border-linen pt-4">
            <button className="min-h-9 text-sm font-semibold text-wine transition hover:opacity-70">
              {t('fee.student.delete')}
            </button>
            <p className={hint}>{t('fee.student.deleteHint')}</p>
          </form>
        </section>
      </div>
    </div>
  );
}
