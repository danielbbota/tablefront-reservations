import Link from 'next/link';
import { CalendarX2, Clock, MapPin, Settings2, Sparkles, User } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { isRealDate } from '@/lib/appointments/data';
import { ensureSessions, ensureUpcomingSessions, teacherNames } from '@/lib/classes/data';
import { addDays, occupancyBySession, occupancyOf } from '@/lib/classes/logic';
import { asLang, getT, LOCALE } from '@/lib/i18n';
import type { ClassBooking, ClassSession } from '@/lib/types';
import AgendaControls from '../agenda/agenda-controls';

/** Monday of the week a date falls in. */
function weekStartOf(date: string): string {
  const dow = new Date(date + 'T00:00:00Z').getUTCDay();
  return addDays(date, -((dow + 6) % 7));
}

/**
 * The timetable: one week at a glance and, for the chosen day, every class
 * with how full it is, who is waiting and whether somebody new is coming.
 */
export default async function ClassesPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; error?: string }>;
}) {
  const params = await searchParams;
  const { supabase, business } = await requireBusiness('classes');
  const lang = asLang(business.language);
  const t = getT(lang);

  const today = nowInTimezone(business.timezone).date;
  const date = isRealDate(params.date) ? params.date : today;
  const weekStart = weekStartOf(date);
  const weekEnd = addDays(weekStart, 6);

  // Turn the weekly timetable into real classes: always for the weeks ahead,
  // and for the week on screen when the owner browses further out.
  await ensureUpcomingSessions(business);
  if (weekEnd > today) await ensureSessions(business.id, weekStart < today ? today : weekStart, weekEnd);

  const [{ data: sessionRows }, teachers, { count: typeCount }] = await Promise.all([
    supabase
      .from('class_sessions')
      .select('*')
      .gte('date', weekStart)
      .lte('date', weekEnd)
      .order('date')
      .order('start_time')
      .returns<ClassSession[]>(),
    teacherNames(supabase, business.id),
    supabase.from('class_types').select('id', { count: 'exact', head: true }),
  ]);
  const sessions = sessionRows ?? [];
  const ids = sessions.map((s) => s.id);
  const { data: bookingRows } = ids.length
    ? await supabase
        .from('class_bookings')
        .select('session_id, status, is_new')
        .in('session_id', ids)
        .returns<Pick<ClassBooking, 'session_id' | 'status' | 'is_new'>[]>()
    : { data: [] };
  const occupancy = occupancyBySession(bookingRows ?? []);

  const daySessions = sessions.filter((s) => s.date === date);
  const live = daySessions.filter((s) => s.status === 'scheduled');

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStart, i);
    const [yy, mm, dd] = d.split('-').map(Number);
    const label = new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString(LOCALE[lang], {
      weekday: 'short',
      timeZone: 'UTC',
    })
      // pt-PT "short" is still "segunda"; three letters fit seven across a phone.
      .replace('.', '')
      .slice(0, 3);
    const count = sessions.filter((s) => s.date === d && s.status === 'scheduled').length;
    return { date: d, label, day: dd, count };
  });

  const [yy, mm, dd] = date.split('-').map(Number);
  const dateLabel = new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString(LOCALE[lang], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const sum = (pick: (o: ReturnType<typeof occupancyOf>) => number) =>
    live.reduce((n, s) => n + pick(occupancyOf(occupancy, s.id)), 0);
  const stats = [
    { label: t('cls.stats.classes'), value: String(live.length) },
    { label: t('cls.stats.students'), value: String(sum((o) => o.confirmed)) },
    { label: t('cls.stats.new'), value: String(sum((o) => o.newStudents)) },
  ];

  return (
    <div className="tf-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold tracking-tight text-espresso">
            {dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}
            {date === today && (
              <span className="ml-3 inline-block translate-y-[-3px] rounded-full bg-caramel/20 px-3 py-1 align-middle font-sans text-xs font-semibold uppercase tracking-wide text-terracotta">
                {t('common.today')}
              </span>
            )}
          </h1>
          <p className="mt-1.5 text-sm text-espresso/60">{business.name}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AgendaControls
            date={date}
            base="/classes"
            labels={{
              today: t('common.today'),
              previous: t('common.previous'),
              next: t('common.next'),
              pick: t('form.date'),
            }}
          />
          <Link
            href="/classes/setup"
            className="flex min-h-11 items-center gap-2 rounded-lg bg-espresso px-4 py-2 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-95"
          >
            <Settings2 size={16} aria-hidden />
            {t('cls.setupLink')}
          </Link>
        </div>
      </div>

      {params.error && (
        <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">
          {params.error}
        </p>
      )}

      <nav aria-label={t('cls.week')} className="mt-6 grid grid-cols-7 gap-1.5 sm:max-w-md">
        {weekDays.map((w) => {
          const active = w.date === date;
          return (
            <Link
              key={w.date}
              href={`/classes?date=${w.date}`}
              aria-current={active ? 'date' : undefined}
              className={`flex min-h-16 flex-col items-center justify-center rounded-xl border px-1 py-2 text-center transition ${
                active
                  ? 'border-espresso bg-espresso text-cream shadow-card'
                  : w.date === today
                    ? 'border-caramel bg-white text-espresso hover:bg-sand'
                    : 'border-linen bg-white text-espresso hover:border-caramel'
              }`}
            >
              <span className={`text-[11px] uppercase tracking-wide ${active ? 'text-cream/70' : 'text-espresso/60'}`}>
                {w.label}
              </span>
              <span className="tabular font-serif text-lg font-semibold leading-tight">{w.day}</span>
              <span className={`tabular text-[11px] ${active ? 'text-cream/70' : 'text-espresso/60'}`}>
                {w.count || '·'}
              </span>
            </Link>
          );
        })}
      </nav>

      <dl className="mt-6 grid grid-cols-3 gap-3 sm:max-w-xl">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-linen bg-white px-4 py-3 shadow-card">
            <dt className="text-xs text-espresso/60">{s.label}</dt>
            <dd className="tabular mt-0.5 font-serif text-2xl font-semibold text-espresso">{s.value}</dd>
          </div>
        ))}
      </dl>

      {!typeCount ? (
        <div className="mt-6 rounded-2xl border border-caramel/40 bg-caramel/10 p-6 text-sm text-espresso">
          <p>{t('cls.setupHint')}</p>
          <Link
            href="/classes/setup"
            className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-espresso px-4 py-2 text-sm font-semibold text-cream transition hover:bg-terracotta"
          >
            {t('cls.setupLink')}
          </Link>
        </div>
      ) : daySessions.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-linen bg-white p-14 text-center text-sm text-espresso/60 shadow-card">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
            <CalendarX2 size={24} aria-hidden className="text-caramel" />
          </span>
          {t('cls.empty')}
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 lg:grid-cols-2">
          {daySessions.map((s) => {
            const o = occupancyOf(occupancy, s.id);
            const cancelled = s.status === 'cancelled';
            const full = o.confirmed >= s.capacity;
            const pct = Math.min(100, Math.round((o.confirmed / s.capacity) * 100));
            const teacher = s.staff_id ? teachers.get(s.staff_id) : null;
            return (
              <li key={s.id}>
                <Link
                  href={`/classes/${s.id}`}
                  className={`tf-lift flex h-full gap-4 rounded-2xl border border-linen bg-white p-4 shadow-card transition hover:border-caramel ${
                    cancelled ? 'opacity-60' : ''
                  }`}
                >
                  <span aria-hidden className="w-1.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="tabular flex items-center gap-1.5 text-sm font-semibold text-espresso">
                        <Clock size={14} aria-hidden className="text-caramel" />
                        {normalizeSlot(s.start_time)}–{normalizeSlot(s.end_time)}
                      </span>
                      {cancelled && (
                        <span className="rounded-md bg-wine/10 px-1.5 py-0.5 text-xs font-semibold text-wine">
                          {t('cls.cancelled')}
                        </span>
                      )}
                      {!cancelled && full && (
                        <span className="rounded-md bg-espresso px-1.5 py-0.5 text-xs font-semibold text-cream">
                          {t('cls.full')}
                        </span>
                      )}
                      {!cancelled && o.newStudents > 0 && (
                        <span className="flex items-center gap-1 rounded-md bg-leaf/15 px-1.5 py-0.5 text-xs font-semibold text-leaf">
                          <Sparkles size={12} aria-hidden />
                          {o.newStudents === 1 ? t('cls.newCount1') : t('cls.newCount', { n: String(o.newStudents) })}
                        </span>
                      )}
                    </div>
                    <p className={`mt-1 font-serif text-lg font-semibold text-espresso ${cancelled ? 'line-through' : ''}`}>
                      {s.class_name}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-espresso/60">
                      <span className="flex items-center gap-1">
                        <User size={12} aria-hidden />
                        {teacher ?? t('cls.noTeacher')}
                      </span>
                      {s.location && (
                        <span className="flex items-center gap-1">
                          <MapPin size={12} aria-hidden />
                          {s.location}
                        </span>
                      )}
                    </p>
                    <div className="mt-3 flex items-center gap-3">
                      <div
                        role="img"
                        aria-label={t('cls.places', { n: String(o.confirmed), cap: String(s.capacity) })}
                        className="h-2 flex-1 overflow-hidden rounded-full bg-sand"
                      >
                        <div
                          className={`h-full rounded-full ${full ? 'bg-terracotta' : 'bg-caramel'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="tabular text-xs font-semibold text-espresso">
                        {t('cls.places', { n: String(o.confirmed), cap: String(s.capacity) })}
                      </span>
                    </div>
                    {o.waitlisted > 0 && (
                      <p className="tabular mt-1.5 text-xs font-medium text-terracotta">
                        {t('cls.waitlistCount', { n: String(o.waitlisted) })}
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
