import { Mail, Phone, Search, Users } from 'lucide-react';
import { requireBusiness } from '@/lib/business';
import { nowInTimezone } from '@/lib/availability';
import { aggregateStudents } from '@/lib/classes/logic';
import { asLang, getT, LOCALE } from '@/lib/i18n';
import type { ClassBooking, ClassSession } from '@/lib/types';

/**
 * Everyone who ever booked a class. There are no student accounts: a person
 * is recognised by the email (or phone number) they book with.
 */
export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const { supabase, business } = await requireBusiness('classes');
  const lang = asLang(business.language);
  const t = getT(lang);
  const today = nowInTimezone(business.timezone).date;

  const [{ data: bookings }, { data: sessions }] = await Promise.all([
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

  const all = aggregateStudents(bookings ?? [], sessions ?? [], today);
  const needle = (q ?? '').trim().toLowerCase();
  const students = needle
    ? all.filter((s) => `${s.name} ${s.email} ${s.phone}`.toLowerCase().includes(needle))
    : all;

  const day = (date: string | null) => {
    if (!date) return '—';
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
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

      {students.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-linen bg-white p-14 text-center text-sm text-espresso/60 shadow-card">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
            <Users size={24} aria-hidden className="text-caramel" />
          </span>
          {t('cls.students.empty')}
        </div>
      ) : (
        <>
          <p className="tabular mt-6 text-xs font-semibold uppercase tracking-wider text-espresso/60">
            {t('cls.students.total', { n: String(students.length) })}
          </p>
          <div className="mt-2 overflow-x-auto rounded-2xl border border-linen bg-white shadow-card">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="border-b border-linen bg-sand/50 text-xs font-semibold uppercase tracking-wider text-espresso/70">
                <tr>
                  <th scope="col" className="px-5 py-3">{t('common.name')}</th>
                  <th scope="col" className="px-3 py-3 text-right">{t('cls.students.attended')}</th>
                  <th scope="col" className="px-3 py-3 text-right">{t('cls.students.noShows')}</th>
                  <th scope="col" className="px-3 py-3 text-right">{t('cls.students.upcoming')}</th>
                  <th scope="col" className="px-3 py-3">{t('cls.students.last')}</th>
                  <th scope="col" className="px-5 py-3">{t('cls.students.next')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linen/60">
                {students.map((s) => (
                  <tr key={s.key} className="transition-colors hover:bg-sand/30">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-espresso">
                        {s.name}
                        {s.attended === 0 && (
                          <span className="ml-2 rounded-md bg-leaf/15 px-1.5 py-0.5 text-xs font-semibold text-leaf">
                            {t('cls.new')}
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
                    <td className="tabular px-3 py-3.5 text-right font-semibold text-espresso">{s.attended}</td>
                    <td className={`tabular px-3 py-3.5 text-right ${s.noShows ? 'font-semibold text-wine' : 'text-espresso/50'}`}>
                      {s.noShows}
                    </td>
                    <td className="tabular px-3 py-3.5 text-right text-espresso">{s.upcoming}</td>
                    <td className="tabular px-3 py-3.5 text-espresso/70">{day(s.lastDate)}</td>
                    <td className="tabular px-5 py-3.5 text-espresso/70">{day(s.nextDate)}</td>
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
