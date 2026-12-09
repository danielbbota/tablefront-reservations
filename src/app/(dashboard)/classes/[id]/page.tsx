import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Clock, Mail, MapPin, Phone, Repeat, Sparkles, User, Users, Wallet } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import {
  addStudent,
  deleteSession,
  promoteBooking,
  removeBooking,
  setAttendance,
  setSessionStatus,
  updateSession,
} from '@/app/classes-actions';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { UUID_RE } from '@/lib/appointments/data';
import { feeOf, overdueMonths, paidMonthsByStudent } from '@/lib/classes/fees';
import { studentKey } from '@/lib/classes/logic';
import { asLang, getT, LOCALE } from '@/lib/i18n';
import {
  classSettingsOf,
  type ClassAttendance,
  type ClassBooking,
  type ClassPayment,
  type ClassPlan,
  type ClassSession,
  type ClassStudent,
  type Staff,
} from '@/lib/types';

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30 disabled:bg-sand/60 disabled:text-espresso/60';
const label = 'block text-sm font-medium text-espresso';
const card = 'rounded-2xl border border-linen bg-white shadow-card';

const ATTENDANCE_STYLE: Record<ClassAttendance, { on: string; off: string }> = {
  attended: {
    on: 'border-leaf bg-leaf text-cream',
    off: 'border-linen bg-white text-espresso hover:border-leaf',
  },
  no_show: {
    on: 'border-wine bg-wine text-cream',
    off: 'border-linen bg-white text-espresso hover:border-wine',
  },
};

/** One class: who is in it, who is waiting, attendance, and its details. */
export default async function ClassSessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string; waitlisted?: string }>;
}) {
  const { id } = await params;
  const { error, saved, waitlisted } = await searchParams;
  const { supabase, business } = await requireBusiness('classes');
  const lang = asLang(business.language);
  const t = getT(lang);
  if (!UUID_RE.test(id)) notFound();

  const [{ data: session }, { data: bookingRows }, { data: staffRows }] = await Promise.all([
    supabase.from('class_sessions').select('*').eq('id', id).maybeSingle<ClassSession>(),
    supabase
      .from('class_bookings')
      .select('*')
      .eq('session_id', id)
      .order('created_at')
      .returns<ClassBooking[]>(),
    supabase.from('staff').select('*').order('sort').order('name').returns<Staff[]>(),
  ]);
  if (!session) notFound();

  const bookings = bookingRows ?? [];

  // Who these people are in the studio's records, and whether their monthly
  // fee is late. Only the studio sees this; it changes nothing for the student.
  const keys = [...new Set(bookings.map((b) => studentKey(b)).filter((k): k is string => !!k))];
  const [{ data: studentRows }, { data: planRows }] = keys.length
    ? await Promise.all([
        supabase.from('class_students').select('*').in('match_key', keys).returns<ClassStudent[]>(),
        supabase.from('class_plans').select('id, price_cents').returns<Pick<ClassPlan, 'id' | 'price_cents'>[]>(),
      ])
    : [{ data: [] as ClassStudent[] }, { data: [] as Pick<ClassPlan, 'id' | 'price_cents'>[] }];
  const students = studentRows ?? [];
  const { data: paymentRows } = students.length
    ? await supabase
        .from('class_payments')
        .select('student_id, month')
        .in('student_id', students.map((st) => st.id))
        .returns<Pick<ClassPayment, 'student_id' | 'month'>[]>()
    : { data: [] };
  const planById = new Map((planRows ?? []).map((p) => [p.id, p]));
  const paid = paidMonthsByStudent(paymentRows ?? []);
  const today = nowInTimezone(business.timezone).date;
  const { feeDueDay } = classSettingsOf(business);
  const studentByKey = new Map(students.map((st) => [st.match_key, st]));
  const recordOf = (b: ClassBooking) => studentByKey.get(studentKey(b) ?? '') ?? null;
  const feeLate = (b: ClassBooking) => {
    const st = recordOf(b);
    return !!st && overdueMonths(st, feeOf(st, planById), paid.get(st.id) ?? new Set(), today, feeDueDay).length > 0;
  };
  const nameOf = (b: ClassBooking) => {
    const st = recordOf(b);
    return (
      <>
        {st ? (
          <Link href={`/classes/students/${st.id}`} className="hover:text-terracotta hover:underline">
            {b.guest_name}
          </Link>
        ) : (
          b.guest_name
        )}
        {b.enrollment_id && (
          <Repeat size={13} aria-label={t('fee.fixed.badge')} className="ml-1.5 inline translate-y-[-1px] text-espresso/40" />
        )}
        {feeLate(b) && (
          <span className="ml-2 inline-flex translate-y-[-1px] items-center gap-1 rounded-md bg-wine/10 px-1.5 py-0.5 align-middle text-xs font-semibold text-wine">
            <Wallet size={12} aria-hidden />
            {t('fee.lateBadge')}
          </span>
        )}
      </>
    );
  };
  const inClass = bookings.filter((b) => b.status === 'confirmed');
  const waiting = bookings.filter((b) => b.status === 'waitlisted');
  const staff = (staffRows ?? []).filter((s) => s.active || s.id === session.staff_id);
  const teacher = staff.find((s) => s.id === session.staff_id)?.name ?? null;
  const cancelled = session.status === 'cancelled';
  const hasStudents = inClass.length + waiting.length > 0;
  const full = inClass.length >= session.capacity;

  const [yy, mm, dd] = session.date.split('-').map(Number);
  const dateLabel = new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString(LOCALE[lang], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const contact = (b: ClassBooking) => (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-espresso/60">
      {b.guest_phone && (
        <a href={`tel:${b.guest_phone}`} className="flex items-center gap-1 hover:text-terracotta">
          <Phone size={12} aria-hidden />
          {b.guest_phone}
        </a>
      )}
      {b.guest_email && (
        <a href={`mailto:${b.guest_email}`} className="flex items-center gap-1 hover:text-terracotta">
          <Mail size={12} aria-hidden />
          {b.guest_email}
        </a>
      )}
      {b.source === 'manual' && <span>{t('cls.source.manual')}</span>}
    </p>
  );

  const newBadge = (
    <span className="ml-2 inline-flex translate-y-[-1px] items-center gap-1 rounded-md bg-leaf/15 px-1.5 py-0.5 align-middle text-xs font-semibold text-leaf">
      <Sparkles size={12} aria-hidden />
      {t('cls.new')}
    </span>
  );

  const attendanceBtn = (b: ClassBooking, status: ClassAttendance, text: string) => {
    const on = b.attendance === status;
    const style = ATTENDANCE_STYLE[status];
    return (
      <form action={setAttendance.bind(null, b.id, session.id, status)}>
        <button
          aria-pressed={on}
          className={`min-h-9 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${on ? style.on : style.off}`}
        >
          {text}
        </button>
      </form>
    );
  };

  const removeBtn = (b: ClassBooking) => (
    <form action={removeBooking.bind(null, b.id, session.id)}>
      <button className="min-h-9 px-1 text-xs font-semibold text-wine transition hover:opacity-70">
        {t('cls.session.remove')}
      </button>
    </form>
  );

  return (
    <div className="tf-rise">
      <Link
        href={`/classes?date=${session.date}`}
        className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-espresso/60 transition hover:text-espresso"
      >
        <ArrowLeft size={15} aria-hidden />
        {t('nav.classes.timetable')}
      </Link>

      <div className="mt-2 flex items-start gap-4">
        <span aria-hidden className="mt-1.5 h-12 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: session.color }} />
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">
            {session.class_name}
            {cancelled && (
              <span className="ml-3 inline-block translate-y-[-3px] rounded-full bg-wine/10 px-3 py-1 align-middle font-sans text-xs font-semibold uppercase tracking-wide text-wine">
                {t('cls.cancelled')}
              </span>
            )}
          </h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-espresso/70">
            <span className="tabular flex items-center gap-1.5">
              <Clock size={14} aria-hidden className="text-caramel" />
              {dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)} · {normalizeSlot(session.start_time)}–
              {normalizeSlot(session.end_time)}
            </span>
            <span className="flex items-center gap-1.5">
              <User size={14} aria-hidden className="text-caramel" />
              {teacher ?? t('cls.noTeacher')}
            </span>
            {session.location && (
              <span className="flex items-center gap-1.5">
                <MapPin size={14} aria-hidden className="text-caramel" />
                {session.location}
              </span>
            )}
            <span className="tabular flex items-center gap-1.5 font-semibold text-espresso">
              <Users size={14} aria-hidden className="text-caramel" />
              {t('cls.places', { n: String(inClass.length), cap: String(session.capacity) })}
            </span>
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">
          {error}
        </p>
      )}
      {saved && <p className="mt-4 rounded-lg bg-leaf/10 px-4 py-2.5 text-sm text-leaf">{t('common.saved')}</p>}
      {waitlisted && (
        <p className="mt-4 rounded-lg bg-caramel/15 px-4 py-2.5 text-sm text-espresso">{t('cls.addedWaitlist')}</p>
      )}
      {cancelled && (
        <p className="mt-4 rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">{t('cls.session.cancelledNotice')}</p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section className={`${card} overflow-hidden`}>
            <header className="flex items-center justify-between border-b border-linen bg-sand/50 px-5 py-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-espresso/70">
                {t('cls.session.students')}
              </h2>
              <span className="tabular text-xs font-semibold text-espresso/70">
                {inClass.length} / {session.capacity}
              </span>
            </header>
            {inClass.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-espresso/60">{t('cls.session.noStudents')}</p>
            ) : (
              <ul className="divide-y divide-linen/60">
                {inClass.map((b, i) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="font-medium text-espresso">
                        <span className="tabular mr-2 text-xs text-espresso/50">{i + 1}</span>
                        {nameOf(b)}
                        {b.is_new && newBadge}
                      </p>
                      {contact(b)}
                      {b.notes && <p className="mt-1 text-xs italic text-espresso/70">{b.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {attendanceBtn(b, 'attended', t('cls.att.attended'))}
                      {attendanceBtn(b, 'no_show', t('cls.att.noShow'))}
                      {removeBtn(b)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {waiting.length > 0 && (
            <section className={`${card} overflow-hidden`}>
              <header className="flex items-center justify-between border-b border-linen bg-sand/50 px-5 py-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-espresso/70">
                  {t('cls.session.waitlist')}
                </h2>
                <span className="tabular text-xs font-semibold text-espresso/70">{waiting.length}</span>
              </header>
              <ol className="divide-y divide-linen/60">
                {waiting.map((b, i) => (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <p className="font-medium text-espresso">
                        <span className="tabular mr-2 text-xs text-espresso/50">{i + 1}</span>
                        {nameOf(b)}
                        {b.is_new && newBadge}
                      </p>
                      {contact(b)}
                    </div>
                    <div className="flex items-center gap-2">
                      {!cancelled && (
                        <form action={promoteBooking.bind(null, b.id, session.id)}>
                          <button className="min-h-9 rounded-full border border-linen bg-white px-3 py-1.5 text-xs font-semibold text-espresso transition hover:border-caramel active:scale-95">
                            {t('cls.session.promote')}
                          </button>
                        </form>
                      )}
                      {removeBtn(b)}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {hasStudents && <p className="text-xs text-espresso/60">{t('cls.session.removeNote')}</p>}
        </div>

        <div className="space-y-6">
          {!cancelled && (
            <form action={addStudent.bind(null, session.id)} className={`${card} space-y-4 p-6`}>
              <div>
                <h2 className="font-serif text-lg font-semibold text-espresso">{t('cls.session.addStudent')}</h2>
                <p className="mt-1 text-xs text-espresso/60">{t('cls.session.addHint')}</p>
              </div>
              <div>
                <label htmlFor="name" className={label}>{t('cls.session.studentName')}</label>
                <input id="name" name="name" required maxLength={120} autoComplete="off" className={input} />
              </div>
              <div>
                <label htmlFor="phone" className={label}>
                  {t('form.phone')} <span className="font-normal text-espresso/50">({t('common.optional')})</span>
                </label>
                <input id="phone" name="phone" type="tel" maxLength={40} autoComplete="off" className={input} />
              </div>
              <div>
                <label htmlFor="email" className={label}>
                  {t('form.email')} <span className="font-normal text-espresso/50">({t('common.optional')})</span>
                </label>
                <input id="email" name="email" type="email" maxLength={200} autoComplete="off" className={input} />
                <p className="mt-1 text-xs text-espresso/60">{t('cls.session.contactHint')}</p>
              </div>
              {full && (
                <label className="flex items-center gap-2.5 text-sm text-espresso">
                  <input type="checkbox" name="force" className="tf-switch" />
                  {t('cls.session.force')}
                </label>
              )}
              <button className="min-h-11 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]">
                {t('cls.session.addStudent')}
              </button>
            </form>
          )}

          <form action={updateSession.bind(null, session.id)} className={`${card} space-y-4 p-6`}>
            <div>
              <h2 className="font-serif text-lg font-semibold text-espresso">{t('cls.session.details')}</h2>
              <p className="mt-1 text-xs text-espresso/60">
                {t(session.schedule_id ? 'cls.session.fromTimetable' : 'cls.session.oneOff')}
              </p>
            </div>
            <div>
              <label htmlFor="staffId" className={label}>{t('cls.teacher')}</label>
              <select id="staffId" name="staffId" defaultValue={session.staff_id ?? ''} className={input}>
                <option value="">{t('cls.noTeacher')}</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="time" className={label}>{t('cls.sched.time')}</label>
                <input
                  id="time"
                  name="time"
                  type="time"
                  required
                  disabled={hasStudents}
                  defaultValue={normalizeSlot(session.start_time)}
                  className={input}
                />
              </div>
              <div>
                <label htmlFor="capacity" className={label}>{t('cls.capacity')}</label>
                <input
                  id="capacity"
                  name="capacity"
                  type="number"
                  min={1}
                  max={500}
                  required
                  defaultValue={session.capacity}
                  className={input}
                />
              </div>
            </div>
            {hasStudents && <p className="!mt-1.5 text-xs text-espresso/60">{t('cls.session.timeLocked')}</p>}
            <div>
              <label htmlFor="location" className={label}>
                {t('cls.room')} <span className="font-normal text-espresso/50">({t('common.optional')})</span>
              </label>
              <input id="location" name="location" maxLength={80} defaultValue={session.location ?? ''} className={input} />
            </div>
            <div>
              <label htmlFor="notes" className={label}>
                {t('cls.session.note')} <span className="font-normal text-espresso/50">({t('common.optional')})</span>
              </label>
              <textarea id="notes" name="notes" rows={2} maxLength={500} defaultValue={session.notes ?? ''} className={input} />
              <p className="mt-1 text-xs text-espresso/60">{t('cls.session.noteHint')}</p>
            </div>
            <button className="min-h-11 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]">
              {t('form.save')}
            </button>
          </form>

          <div className="text-right">
            {cancelled ? (
              <form action={setSessionStatus.bind(null, session.id, 'scheduled')}>
                <button className="min-h-9 text-xs font-semibold text-terracotta transition hover:opacity-70">
                  {t('cls.session.reopen')}
                </button>
              </form>
            ) : !session.schedule_id && !hasStudents ? (
              <form action={deleteSession.bind(null, session.id)}>
                <button className="min-h-9 text-xs font-semibold text-wine transition hover:opacity-70">
                  {t('cls.session.delete')}
                </button>
              </form>
            ) : (
              <form action={setSessionStatus.bind(null, session.id, 'cancelled')}>
                <button className="min-h-9 text-xs font-semibold text-wine transition hover:opacity-70">
                  {t('cls.session.cancel')}
                </button>
                <p className="text-xs text-espresso/60">{t('cls.session.cancelHint')}</p>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
