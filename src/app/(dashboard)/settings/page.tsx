import { CalendarX2, Clock, Code2, Globe, MapPin, Trash2 } from 'lucide-react';
import { createServerSupabase } from '@/lib/supabase/server';
import CopyButton from '@/components/copy-button';
import { saveSettings } from '@/app/actions';
import { addClosure, deleteClosure } from '@/app/service-actions';
import { nowInTimezone, realClosures } from '@/lib/availability';
import { asLang, getT, LANGS, LOCALE, type TKey } from '@/lib/i18n';
import { businessTypeOf, type CapacityRule, type Closure, type Restaurant } from '@/lib/types';
import VerticalSettings from './vertical-settings';
import DateField from '@/app/(dashboard)/date-field';

const input =
  'rounded-lg border border-linen bg-white px-2.5 py-2 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30';
const label = 'block text-sm font-medium text-espresso';

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string; paysaved?: string; stripe?: string }>;
}) {
  const params = await searchParams;
  const { error, saved } = params;
  const supabase = await createServerSupabase();
  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('*')
    .single<Restaurant>();
  if (!restaurant) return null;
  if (businessTypeOf(restaurant) !== 'restaurant') {
    return <VerticalSettings supabase={supabase} business={restaurant} params={params} />;
  }
  const lang = asLang(restaurant.language);
  const t = getT(lang);

  const { data: rules } = await supabase
    .from('capacity_rules')
    .select('*')
    .is('specific_date', null)
    .is('time_slot', null)
    .returns<CapacityRule[]>();
  const capByDay = new Map((rules ?? []).map((r) => [r.day_of_week, r.max_covers]));

  // Closed dates that are not over yet. No rows on a database without migration 0009.
  const today = nowInTimezone(restaurant.timezone).date;
  // Online stops of one service are managed on the day view, not listed here.
  const { data: closureRows } = await supabase
    .from('closures')
    .select('*')
    .gte('end_date', today)
    .order('start_date', { ascending: true })
    .returns<Closure[]>();
  const closures = realClosures(closureRows ?? []);
  const fmtDate = (date: string) => {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  };

  const timezones = Intl.supportedValuesOf('timeZone');
  if (!timezones.includes(restaurant.timezone)) timezones.unshift(restaurant.timezone);

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://app.tablesfront.com';
  const snippet = `<div data-tablefront-widget data-restaurant="${restaurant.id}"></div>\n<script src="${appUrl}/widget.js" async></script>`;

  return (
    <div className="tf-rise max-w-2xl space-y-8">
      <div>
        <h1 className="font-serif text-2xl font-semibold text-espresso">{t('settings.title')}</h1>
        <p className="mt-1.5 text-sm text-espresso/60">
          {t('settings.subtitle')} {restaurant.name}.
        </p>
      </div>

      {error && (
        <p className="rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">{error}</p>
      )}
      {saved && (
        <p className="rounded-lg bg-leaf/10 px-4 py-2.5 text-sm text-leaf">{t('settings.saved')}</p>
      )}

      <form
        action={saveSettings}
        className="space-y-6 rounded-2xl border border-linen bg-white p-6 shadow-card"
      >
        <div>
          <label htmlFor="language" className={`${label} flex items-center gap-1.5`}><Globe size={14} aria-hidden className="text-caramel" />{t('settings.language')}</label>
          <select id="language" name="language" defaultValue={lang} className={`${input} mt-1 w-full`}>
            {Object.entries(LANGS).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-espresso/50">{t('settings.languageHint')}</p>
        </div>

        <div>
          <label htmlFor="timezone" className={`${label} flex items-center gap-1.5`}>
            <MapPin size={14} aria-hidden className="text-caramel" />
            {t('settings.timezone')}
          </label>
          <select
            id="timezone"
            name="timezone"
            defaultValue={restaurant.timezone}
            className={`${input} mt-1 w-full`}
          >
            {timezones.map((tz) => (
              <option key={tz} value={tz}>
                {tz.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-espresso/50">{t('settings.timezoneHint')}</p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="slotInterval" className={label}>{t('settings.slotInterval')}</label>
            <input
              id="slotInterval"
              name="slotInterval"
              type="number"
              min={15}
              max={120}
              step={5}
              defaultValue={restaurant.slot_interval_minutes}
              className={`${input} mt-1 w-full`}
            />
          </div>
          <div>
            <label htmlFor="defaultMaxCovers" className={label}>{t('settings.defaultCap')}</label>
            <input
              id="defaultMaxCovers"
              name="defaultMaxCovers"
              type="number"
              min={0}
              defaultValue={restaurant.default_max_covers}
              className={`${input} mt-1 w-full`}
            />
          </div>
        </div>

        <div>
          <label htmlFor="turnTime" className={label}>{t('settings.turnTime')}</label>
          <input
            id="turnTime"
            name="turnTime"
            type="number"
            min={30}
            max={360}
            step={15}
            defaultValue={restaurant.turn_time_minutes ?? 90}
            className={`${input} mt-1 w-full`}
          />
          <p className="mt-1 text-xs text-espresso/50">{t('settings.turnTimeHint')}</p>
        </div>

        <div>
          <label htmlFor="lastBooking" className={label}>{t('settings.lastBooking')}</label>
          <input
            id="lastBooking"
            name="lastBooking"
            type="number"
            min={0}
            max={360}
            step={5}
            defaultValue={restaurant.last_booking_minutes ?? ''}
            placeholder={String(restaurant.slot_interval_minutes)}
            className={`${input} mt-1 w-full`}
          />
          <p className="mt-1 text-xs text-espresso/50">{t('settings.lastBookingHint')}</p>
        </div>

        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-espresso"><Clock size={14} aria-hidden className="text-caramel" />{t('settings.hoursTitle')}</h2>
          <p className="mt-1 text-xs text-espresso/50">{t('settings.hoursHint')}</p>
          <p className="mt-1 text-xs text-espresso/50">{t('settings.secondServiceHint')}</p>
          <div className="mt-4 space-y-2.5">
            {Array.from({ length: 7 }, (_, d) => {
              const h = restaurant.operating_hours[String(d)] ?? {
                open: '18:00',
                close: '22:00',
                closed: true,
              };
              return (
                <div key={d} className="rounded-lg px-2 py-1.5 odd:bg-sand/40 [&_input:not([type=checkbox])]:w-full [&_input:not([type=checkbox])]:min-w-0">
                <div className="grid grid-cols-3 items-center gap-x-2 gap-y-1.5 sm:grid-cols-[7.5rem_auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3">
                  <span className="col-span-2 text-sm font-medium text-espresso sm:col-span-1 sm:font-normal">{t(`days.${d}` as TKey)}</span>
                  <label className="flex items-center justify-end gap-1.5 text-xs text-espresso/60 sm:justify-start">
                    <input type="checkbox" name={`closed_${d}`} defaultChecked={h.closed} className="tf-switch" />
                    {t('settings.closed')}
                  </label>
                  <input type="time" name={`open_${d}`} defaultValue={h.open} className={input} />
                  <input type="time" name={`close_${d}`} defaultValue={h.close} className={input} />
                  <input
                    type="number"
                    name={`cap_${d}`}
                    min={0}
                    placeholder={t('settings.capPlaceholder')}
                    defaultValue={capByDay.get(d) ?? ''}
                    className={input}
                  />
                </div>
                <div className="mt-2 grid grid-cols-3 items-center gap-x-2 gap-y-1.5 sm:grid-cols-[7.5rem_auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3">
                  <span aria-hidden className="hidden sm:block" />
                  <span className="col-span-3 text-xs text-espresso/60 sm:col-span-1">{t('settings.secondService')}</span>
                  <input
                    type="time"
                    name={`open2_${d}`}
                    defaultValue={h.open2 ?? ''}
                    aria-label={`${t(`days.${d}` as TKey)} — ${t('settings.secondService')} (${t('closures.from')})`}
                    className={input}
                  />
                  <input
                    type="time"
                    name={`close2_${d}`}
                    defaultValue={h.close2 ?? ''}
                    aria-label={`${t(`days.${d}` as TKey)} — ${t('settings.secondService')} (${t('closures.to')})`}
                    className={input}
                  />
                  <span aria-hidden className="hidden sm:block" />
                </div>
                </div>
              );
            })}
          </div>
        </div>

        <button className="min-h-11 rounded-lg bg-espresso px-6 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]">
          {t('settings.save')}
        </button>
      </form>

      <div id="closures" className="scroll-mt-24 rounded-2xl border border-linen bg-white p-6 shadow-card">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-espresso">
          <CalendarX2 size={14} aria-hidden className="text-caramel" />
          {t('closures.title')}
        </h2>
        <p className="mt-1 text-xs text-espresso/50">{t('closures.hint')}</p>

        {(closures ?? []).length === 0 ? (
          <p className="mt-4 text-sm text-espresso/40">{t('closures.empty')}</p>
        ) : (
          <ul className="mt-4 divide-y divide-linen/60">
            {(closures ?? []).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm text-espresso">
                <span>
                  <span className="font-medium">
                    {fmtDate(c.start_date)}
                    {c.end_date !== c.start_date && ` – ${fmtDate(c.end_date)}`}
                  </span>
                  <span className="ml-2 rounded-md bg-sand px-1.5 py-0.5 text-xs font-semibold text-espresso/70">
                    {c.service === 'all'
                      ? t('closures.all')
                      : t(c.service === 'lunch' ? 'service.lunch' : 'service.dinner')}
                  </span>
                  {c.note && <span className="ml-2 text-xs text-espresso/50">{c.note}</span>}
                </span>
                <form action={deleteClosure.bind(null, c.id)}>
                  <button className="flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-wine transition hover:bg-wine/10">
                    <Trash2 size={13} aria-hidden />
                    {t('closures.delete')}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}

        <form action={addClosure} className="mt-5 grid grid-cols-2 gap-3 border-t border-linen pt-5 sm:grid-cols-4">
          <div>
            <label htmlFor="closureStart" className="block text-xs font-medium text-espresso/70">{t('closures.from')}</label>
            <DateField id="closureStart" name="start"  required min={today} className={`${input} mt-1 w-full`} />
          </div>
          <div>
            <label htmlFor="closureEnd" className="block text-xs font-medium text-espresso/70">{t('closures.to')}</label>
            <DateField id="closureEnd" name="end"  min={today} className={`${input} mt-1 w-full`} />
          </div>
          <div>
            <label htmlFor="closureService" className="block text-xs font-medium text-espresso/70">{t('closures.service')}</label>
            <select id="closureService" name="service" defaultValue="all" className={`${input} mt-1 w-full`}>
              <option value="all">{t('closures.all')}</option>
              <option value="lunch">{t('service.lunch')}</option>
              <option value="dinner">{t('service.dinner')}</option>
            </select>
          </div>
          <div>
            <label htmlFor="closureNote" className="block text-xs font-medium text-espresso/70">{t('closures.note')}</label>
            <input id="closureNote" name="note" type="text" maxLength={120} className={`${input} mt-1 w-full`} />
          </div>
          <button className="col-span-2 min-h-11 w-fit rounded-lg bg-espresso px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99] sm:col-span-4">
            {t('closures.add')}
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-linen bg-white p-6 shadow-card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-espresso"><Code2 size={14} aria-hidden className="text-caramel" />{t('settings.embedTitle')}</h2>
          <CopyButton text={snippet} label={t('settings.copy')} copiedLabel={t('settings.copied')} />
        </div>
        <p className="mt-1 text-xs text-espresso/50">{t('settings.embedHint')}</p>
        <pre className="mt-3 whitespace-pre-wrap break-all rounded-lg md:overflow-x-auto md:whitespace-pre md:break-normal bg-espresso p-4 text-xs leading-relaxed text-cream">
          {snippet}
        </pre>
      </div>
    </div>
  );
}
