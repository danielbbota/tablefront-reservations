import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { createServerSupabase } from '@/lib/supabase/server';
import { leaveIfNotRestaurant } from '@/lib/business';
import { nowInTimezone, realClosures } from '@/lib/availability';
import { asLang, getT, LOCALE, type TKey } from '@/lib/i18n';
import { monthGrid, monthGridRange, shiftMonth } from '@/lib/service';
import type { Booking, Closure, Restaurant } from '@/lib/types';

/** The month at a glance: covers per day, split by lunch and dinner. */
export default async function MonthPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;

  const supabase = await createServerSupabase();
  const { data: restaurant } = await supabase.from('restaurants').select('*').single<Restaurant>();
  if (!restaurant) return null;
  leaveIfNotRestaurant(restaurant);
  const lang = asLang(restaurant.language);
  const t = getT(lang);

  const today = nowInTimezone(restaurant.timezone).date;
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7);
  const { first, last, monthStart, monthEnd } = monthGridRange(month);

  const [{ data: bookings }, { data: closures }] = await Promise.all([
    supabase
      .from('bookings')
      .select('date, time_slot, party_size, status')
      .eq('status', 'confirmed')
      .gte('date', first)
      .lte('date', last)
      .returns<Pick<Booking, 'date' | 'time_slot' | 'party_size' | 'status'>[]>(),
    // No rows (not an error) on a database that has not run migration 0009.
    supabase.from('closures').select('*').lte('start_date', last).gte('end_date', first).returns<Closure[]>(),
  ]);

  const days = monthGrid(restaurant, month, bookings ?? [], realClosures(closures ?? []));
  const inMonth = (bookings ?? []).filter((b) => b.date >= monthStart && b.date <= monthEnd);
  const totalCovers = inMonth.reduce((s, b) => s + b.party_size, 0);

  const [y, mo] = month.split('-').map(Number);
  const title = new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString(LOCALE[lang], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  // Monday-first weekday headings.
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((d) => t(`days.${d}` as TKey));
  const arrow =
    'flex h-11 w-11 items-center justify-center rounded-full border border-linen bg-white text-espresso/70 shadow-card transition hover:border-caramel hover:text-espresso';

  return (
    <div className="tf-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold capitalize tracking-tight text-espresso">{title}</h1>
          <p className="tabular mt-1.5 text-sm text-espresso/60">
            {inMonth.length} {t('month.bookings')} · {totalCovers} {t('month.covers')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/month?m=${shiftMonth(month, -1)}`} aria-label={t('month.prev')} className={arrow}>
            <ChevronLeft size={18} aria-hidden />
          </Link>
          <Link
            href="/month"
            className="flex min-h-11 items-center rounded-full border border-linen bg-white px-4 text-sm font-medium text-espresso/70 shadow-card transition hover:border-caramel hover:text-espresso"
          >
            {t('day.today')}
          </Link>
          <Link href={`/month?m=${shiftMonth(month, 1)}`} aria-label={t('month.next')} className={arrow}>
            <ChevronRight size={18} aria-hidden />
          </Link>
        </div>
      </div>

      <div className="mt-6">
        <div className="overflow-hidden rounded-2xl border border-linen bg-white shadow-card">
          <div className="grid grid-cols-7 border-b border-linen bg-sand/50">
            {weekdays.map((w) => (
              <span
                key={w}
                className="px-0.5 py-2.5 text-center text-[10px] sm:px-2 sm:text-[11px] font-semibold uppercase tracking-wider text-espresso/60"
              >
                <span className="sm:hidden">{w.slice(0, 3)}</span>
                <span className="hidden sm:inline">{w}</span>
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const isToday = d.date === today;
              const past = d.date < today;
              return (
                <Link
                  key={d.date}
                  href={`/day?date=${d.date}`}
                  aria-current={isToday ? 'date' : undefined}
                  className={`flex min-h-[4.5rem] min-w-0 flex-col gap-0.5 border-b border-r border-linen/70 p-1 transition-colors sm:min-h-24 sm:gap-1 sm:p-2 hover:bg-sand/40 ${
                    d.inMonth ? '' : 'bg-sand/25'
                  } ${past || !d.inMonth ? 'text-espresso/60' : 'text-espresso'}`}
                >
                  <span
                    className={`tabular flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                      isToday ? 'bg-espresso text-cream' : ''
                    }`}
                  >
                    {d.day}
                  </span>
                  {d.closed ? (
                    <span className="mt-auto max-w-full truncate rounded-md bg-espresso/10 px-1 py-0.5 text-[9px] font-semibold text-espresso/55 sm:w-fit sm:px-1.5 sm:text-[11px]">
                      {t('day.closed')}
                    </span>
                  ) : (
                    d.services.map((s) => (
                      <span key={s.name} className="flex items-baseline justify-between gap-1 text-[11px] leading-tight">
                        <span className="truncate opacity-70">
                          <span className="sm:hidden">{t(s.name === 'lunch' ? 'service.lunch' : 'service.dinner').slice(0, 1)}</span>
                          <span className="hidden sm:inline">{t(s.name === 'lunch' ? 'service.lunch' : 'service.dinner')}</span>
                        </span>
                        {s.closed ? (
                          <span className="font-semibold opacity-60">
                            <span className="sm:hidden">×</span>
                            <span className="hidden sm:inline">{t('day.closed')}</span>
                          </span>
                        ) : (
                          <span className={`tabular font-semibold ${s.covers ? 'text-terracotta' : 'opacity-40'}`}>
                            {s.covers || '·'}
                          </span>
                        )}
                      </span>
                    ))
                  )}
                </Link>
              );
            })}
          </div>
        </div>
        <p className="mt-3 text-xs text-espresso/60 sm:hidden">
          {(['lunch', 'dinner'] as const)
            .map((n) => {
              const name = t(n === 'lunch' ? 'service.lunch' : 'service.dinner');
              return `${name.slice(0, 1)} = ${name}`;
            })
            .join(' · ')}
          {' · × = '}
          {t('day.closed')}
        </p>
      </div>
    </div>
  );
}
