import Link from 'next/link';
import { BadgeCheck, CalendarX2, ChevronLeft, ChevronRight, Globe, Minus, Pencil, Plus, StickyNote } from 'lucide-react';
import { createServerSupabase } from '@/lib/supabase/server';
import { leaveIfNotRestaurant } from '@/lib/business';
import { setServiceStatus } from '@/app/actions';
import { adjustBooking, setOnlineBookings } from '@/app/service-actions';
import { priorVisits } from '@/lib/service';
import { customerMarks } from '@/components/customer-marks';
import {
  closuresOn,
  isClosed,
  normalizeSlot,
  onlineServices,
  realClosures,
  nowInTimezone,
  resolveMaxCovers,
  slotsForDate,
  toMinutes,
} from '@/lib/availability';
import { asLang, getT, LOCALE } from '@/lib/i18n';
import type {
  Booking,
  BookingTable,
  CapacityRule,
  Closure,
  Customer,
  CustomerStats,
  FloorElement,
  FloorTable,
  FloorZone,
  Restaurant,
  ServiceStatus,
} from '@/lib/types';
import DayControls from './day-controls';
import FloorMap, { type MapBooking, type MapZone } from './floor-map';
import WalkInButton from './walk-in-button';

const STATUS_STYLE: Record<ServiceStatus, { on: string; off: string }> = {
  arrived: {
    on: 'bg-caramel text-espresso border-caramel',
    off: 'border-linen text-espresso/50 hover:border-caramel hover:text-espresso',
  },
  seated: {
    on: 'bg-leaf text-cream border-leaf',
    off: 'border-linen text-espresso/50 hover:border-leaf hover:text-espresso',
  },
  left: {
    on: 'bg-espresso/60 text-cream border-espresso/60',
    off: 'border-linen text-espresso/50 hover:border-espresso/60 hover:text-espresso',
  },
  no_show: {
    on: 'bg-wine text-cream border-wine',
    off: 'border-linen text-espresso/50 hover:border-wine hover:text-espresso',
  },
};

function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default async function DayPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; error?: string; mode?: string }>;
}) {
  const { date: dateParam, error, mode } = await searchParams;

  const supabase = await createServerSupabase();
  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('*')
    .single<Restaurant>();
  if (!restaurant) return null;
  leaveIfNotRestaurant(restaurant);
  const lang = asLang(restaurant.language);
  const t = getT(lang);

  const today = nowInTimezone(restaurant.timezone).date;
  const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : today;

  const weekStart = addDays(date, -3);
  const weekEnd = addDays(date, 3);

  const [
    { data: bookings },
    { data: rules },
    { data: weekRows },
    { data: floorZones },
    { data: floorTables },
    { data: floorElements },
    { data: allLinks },
    { data: closureRows },
  ] = await Promise.all([
    supabase
      .from('bookings')
      .select('*')
      .eq('date', date)
      .order('time_slot', { ascending: true })
      .returns<Booking[]>(),
    supabase.from('capacity_rules').select('*').returns<CapacityRule[]>(),
    supabase
      .from('bookings')
      .select('date')
      .eq('status', 'confirmed')
      .gte('date', weekStart)
      .lte('date', weekEnd)
      .returns<Pick<Booking, 'date'>[]>(),
    supabase.from('floor_zones').select('*').order('sort').returns<FloorZone[]>(),
    supabase.from('floor_tables').select('*').returns<FloorTable[]>(),
    supabase.from('floor_elements').select('*').returns<FloorElement[]>(),
    supabase
      .from('booking_tables')
      .select('booking_id, table_id')
      .returns<Pick<BookingTable, 'booking_id' | 'table_id'>[]>(),
    // No rows (not an error) on a database that has not run migration 0009.
    supabase
      .from('closures')
      .select('*')
      .lte('start_date', date)
      .gte('end_date', date)
      .returns<Closure[]>(),
  ]);
  void mode;
  // Real closures shape the day; online stops only switch the widget off.
  const closures = realClosures(closureRows ?? []);
  const online = date >= today ? onlineServices(restaurant, date, closureRows ?? []) : [];

  const weekCounts = new Map<string, number>();
  for (const r of weekRows ?? []) {
    weekCounts.set(r.date, (weekCounts.get(r.date) ?? 0) + 1);
  }
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStart, i);
    const [y, m, dd] = d.split('-').map(Number);
    const label = new Date(Date.UTC(y, m - 1, dd))
      .toLocaleDateString(LOCALE[lang], { weekday: 'short', timeZone: 'UTC' })
      // pt-PT "short" is still "segunda"; three letters fit seven across a phone.
      .replace('.', '')
      .slice(0, 3);
    return { date: d, label, day: dd, count: weekCounts.get(d) ?? 0 };
  });

  const active = (bookings ?? []).filter((b) => b.status === 'confirmed');
  const cancelled = (bookings ?? []).filter((b) => b.status === 'cancelled');
  const totalCovers = active.reduce((sum, b) => sum + b.party_size, 0);

  const activeIds = new Set(active.map((b) => b.id));
  const links = (allLinks ?? []).filter((l) => activeIds.has(l.booking_id));

  const tablesByBooking = new Map<string, string[]>();
  for (const l of links ?? []) {
    const arr = tablesByBooking.get(l.booking_id) ?? [];
    arr.push(l.table_id);
    tablesByBooking.set(l.booking_id, arr);
  }

  const mapZones: MapZone[] = (floorZones ?? []).map((z) => ({
    id: z.id,
    name: z.name,
    tables: (floorTables ?? [])
      .filter((x) => x.zone_id === z.id)
      .map(({ id, name, seats, shape, x, y, w, h, rotation }) => ({
        id, name, seats, shape, x, y, w, h, rotation,
      })),
    elements: (floorElements ?? [])
      .filter((x) => x.zone_id === z.id)
      .map(({ id, kind, label, x, y, w, h, rotation }) => ({
        id, kind, label, x, y, w, h, rotation,
      })),
  }));

  // Guest history for the "1st visit" / "n visits" badges: earlier bookings by
  // the same phone or email. Two narrow lookups, only when someone is booked.
  type History = Pick<Booking, 'id' | 'guest_phone' | 'guest_email' | 'status' | 'service_status' | 'date'>;
  const HISTORY = 'id, guest_phone, guest_email, status, service_status, date';
  const phones = [...new Set(active.map((b) => b.guest_phone).filter(Boolean))];
  const emails = [...new Set(active.map((b) => b.guest_email).filter(Boolean))];
  const [byPhone, byEmail] = await Promise.all([
    phones.length
      ? supabase.from('bookings').select(HISTORY).in('guest_phone', phones).lt('date', date).limit(2000).returns<History[]>()
      : Promise.resolve({ data: [] as History[] }),
    emails.length
      ? supabase.from('bookings').select(HISTORY).in('guest_email', emails).lt('date', date).limit(2000).returns<History[]>()
      : Promise.resolve({ data: [] as History[] }),
  ]);
  const history = [...new Map([...(byPhone.data ?? []), ...(byEmail.data ?? [])].map((h) => [h.id, h])).values()];
  const visits = priorVisits(active, history);

  // Customer records of today's guests: block / warning, VIP and no-shows.
  const customerIds = [...new Set(active.map((b) => b.customer_id).filter((id): id is string => !!id))];
  const [{ data: customerRows }, { data: customerStatRows }] = customerIds.length
    ? await Promise.all([
        supabase.from('customers').select('id, vip, block_level, block_reason').in('id', customerIds)
          .returns<Pick<Customer, 'id' | 'vip' | 'block_level' | 'block_reason'>[]>(),
        supabase.from('customer_stats').select('customer_id, visits, no_shows').in('customer_id', customerIds)
          .returns<Pick<CustomerStats, 'customer_id' | 'visits' | 'no_shows'>[]>(),
      ])
    : [{ data: [] }, { data: [] }];
  const customerOf = new Map((customerRows ?? []).map((c) => [c.id, c]));
  const customerStatsOf = new Map((customerStatRows ?? []).map((s) => [s.customer_id, s]));
  const marksOf = (b: Pick<Booking, 'customer_id'>) => {
    const customer = b.customer_id ? customerOf.get(b.customer_id) : undefined;
    return customer
      ? customerMarks({ customer, stats: customerStatsOf.get(customer.id), t, regular: false })
      : [];
  };

  const mapBookings: MapBooking[] = active.map((b) => ({
    id: b.id,
    name: b.guest_name,
    party: b.party_size,
    time: normalizeSlot(b.time_slot),
    serviceStatus: b.service_status,
    tableIds: tablesByBooking.get(b.id) ?? [],
    note: b.notes,
    visits: visits.get(b.id) ?? null,
    marks: marksOf(b),
    reconfirmed: !!b.reconfirmed_at,
  }));

  const daySlots = slotsForDate(restaurant, date, closures);
  const closedAllDay = isClosed(closures, date);
  const closedNotes = closuresOn(closures, date).map((c) => {
    const what =
      c.service === 'all'
        ? t('day.closed')
        : t('day.closedService', { service: t(c.service === 'lunch' ? 'service.lunch' : 'service.dinner') });
    return c.note ? `${what} — ${c.note}` : what;
  });
  const isToday = date === today;
  const initialMinutes = nowInTimezone(restaurant.timezone).minutes;
  const nearestSlot = daySlots.length
    ? isToday
      ? [...daySlots].filter((sl) => toMinutes(sl) <= initialMinutes).pop() ?? daySlots[0]
      : daySlots[0]
    : null;

  const hasFloor = (floorTables ?? []).length > 0 && mapZones.length > 0;

  const mapLabels = {
    table: t('bookings.table'),
    covers: t('day.covers'),
    edit: t('bookings.edit'),
    empty: t('day.empty'),
    free: t('map.free'),
    reserved: t('map.reserved'),
    arrived: t('day.arrived'),
    seated: t('day.seated'),
    noshow: t('day.noshow'),
    left: t('day.left'),
    assign: t('map.assign'),
    firstVisit: t('day.firstVisit'),
    visits: t('day.visits'),
    reconfirmed: t('day.reconfirmed'),
    fewer: t('day.fewer'),
    more: t('day.more'),
    earlier: t('day.earlier'),
    later: t('day.later'),
    unassigned: t('map.unassigned'),
    assignHint: t('map.assignHint'),
    unassign: t('map.unassign'),
    walkin: t('map.walkin'),
    walkinName: t('map.walkinName'),
    conflict: t('map.conflict'),
    assignAnyway: t('map.assignAnyway'),
    noTables: t('map.noTables'),
    turnNote: t('map.turnNote'),
    cancel: t('bookings.cancel'),
  };

  const bySlot = new Map<string, Booking[]>();
  for (const b of active) {
    const key = normalizeSlot(b.time_slot);
    if (!bySlot.has(key)) bySlot.set(key, []);
    bySlot.get(key)!.push(b);
  }

  const [y, m, d] = date.split('-').map(Number);
  const dateLabel = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const statusBtn = (b: Booking, status: ServiceStatus, label: string) => {
    const s = STATUS_STYLE[status];
    const on = b.service_status === status;
    return (
      <form action={setServiceStatus.bind(null, b.id, status, date)}>
        <button
          aria-pressed={on}
          className={`min-h-9 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${on ? s.on : s.off}`}
        >
          {label}
        </button>
      </form>
    );
  };

  const stepBtn = (b: Booking, field: 'party' | 'time', delta: 1 | -1, label: string) => {
    const Icon = field === 'party' ? (delta === 1 ? Plus : Minus) : delta === 1 ? ChevronRight : ChevronLeft;
    return (
      <form action={adjustBooking.bind(null, b.id, field, delta)}>
        <button
          aria-label={`${label} — ${b.guest_name}`}
          title={label}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-linen text-espresso/50 transition hover:border-caramel hover:text-espresso active:scale-90"
        >
          <Icon size={14} aria-hidden />
        </button>
      </form>
    );
  };

  return (
    <div className="tf-rise">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-[1.7rem] font-semibold capitalize tracking-tight text-espresso">
            {dateLabel}
            {date === today && (
              <span className="ml-3 inline-block translate-y-[-3px] rounded-full bg-caramel/20 px-3 py-1 align-middle font-sans text-xs font-semibold uppercase tracking-wide text-terracotta">
                {t('day.today')}
              </span>
            )}
          </h1>
          <p className="tabular mt-1.5 text-sm text-espresso/60">
            {active.length} {t('day.bookings')} · {totalCovers} {t('day.covers')}
          </p>
        </div>
        <DayControls date={date} todayLabel={t('day.today')} />
      </div>

      <nav aria-label={t('nav.day')} className="mt-6 grid grid-cols-7 gap-1.5 sm:max-w-md">
        {weekDays.map((w) => {
          const selected = w.date === date;
          return (
            <Link
              key={w.date}
              href={`/day?date=${w.date}`}
              aria-current={selected ? 'date' : undefined}
              className={`tf-lift flex min-h-11 flex-col items-center rounded-xl border px-1 py-2 text-center transition-colors ${
                selected
                  ? 'border-espresso bg-espresso text-cream shadow-card'
                  : 'border-linen bg-white text-espresso/70 hover:border-caramel'
              }`}
            >
              <span className="text-[10px] font-semibold uppercase tracking-wide opacity-70">
                {w.label}
              </span>
              <span className="tabular font-serif text-base font-semibold leading-tight">
                {w.day}
              </span>
              <span
                className={`tabular text-[10px] font-semibold ${
                  selected ? 'text-caramel' : w.count ? 'text-terracotta' : 'opacity-40'
                }`}
              >
                {w.count || '·'}
              </span>
            </Link>
          );
        })}
      </nav>

      {!hasFloor && (
        <div className="mt-4 w-fit">
          <WalkInButton
            date={date}
            time={nearestSlot}
            label={t('map.walkin')}
            guestLabel={t('map.walkinName')}
          />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">
          {error}
        </p>
      )}

      {closedNotes.length > 0 && (
        <p
          role="status"
          className={`mt-4 flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium ${
            closedAllDay ? 'bg-wine/10 text-wine' : 'bg-caramel/15 text-espresso'
          }`}
        >
          <CalendarX2 size={15} aria-hidden className="flex-none" />
          {closedNotes.join(' · ')}
        </p>
      )}

      {online.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={t('online.title')}>
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-espresso/50">
            <Globe size={13} aria-hidden />
            {t('online.title')}
          </span>
          {online.map((s) => {
            const service = t(s.name === 'lunch' ? 'service.lunch' : 'service.dinner');
            return (
              <form key={s.name} action={setOnlineBookings.bind(null, date, s.name, s.stopped)}>
                <button
                  aria-pressed={s.stopped}
                  title={t(s.stopped ? 'online.reopenHint' : 'online.stopHint')}
                  className={`flex min-h-11 items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition active:scale-95 ${
                    s.stopped
                      ? 'border-wine bg-wine text-cream hover:bg-wine/90'
                      : 'border-linen bg-white text-espresso/70 hover:border-wine hover:text-wine'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`h-2 w-2 flex-none rounded-full ${s.stopped ? 'bg-cream' : 'bg-leaf'}`}
                  />
                  {t(s.stopped ? 'online.stopped' : 'online.open', { service })}
                  <span className={s.stopped ? 'font-medium underline underline-offset-2' : 'font-medium text-wine'}>
                    {t(s.stopped ? 'online.reopen' : 'online.stop')}
                  </span>
                </button>
              </form>
            );
          })}
        </div>
      )}

      {hasFloor && (
        <FloorMap
          zones={mapZones}
          bookings={mapBookings}
          slots={daySlots}
          turn={restaurant.turn_time_minutes ?? 90}
          interval={restaurant.slot_interval_minutes}
          date={date}
          initialMinutes={initialMinutes}
          isToday={isToday}
          labels={mapLabels}
        />
      )}

      {!hasFloor && active.length === 0 && (
        <div className="mt-8 flex flex-col items-center gap-3 rounded-2xl border border-linen bg-white p-14 text-center text-espresso/40 shadow-card">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand">
            <CalendarX2 size={24} aria-hidden className="text-caramel" />
          </span>
          {t('day.empty')}
        </div>
      )}

      {!hasFloor && (
      <div className="mt-6 space-y-6">
        {Array.from(bySlot.entries()).map(([slot, slotBookings], i) => {
          const cap = resolveMaxCovers(restaurant, rules ?? [], date, slot);
          const covers = slotBookings.reduce((sum, b) => sum + b.party_size, 0);
          const pct = cap > 0 ? Math.min(100, Math.round((covers / cap) * 100)) : 100;
          const barColor =
            pct >= 100 ? 'bg-wine' : pct >= 75 ? 'bg-terracotta' : 'bg-caramel';
          return (
            <section
              key={slot}
              className="tf-rise overflow-hidden rounded-2xl border border-linen bg-white shadow-card"
              style={{ animationDelay: `${Math.min(i * 50, 300)}ms` }}
            >
              <header className="border-b border-linen bg-sand/50 px-5 py-3">
                <div className="flex items-baseline justify-between">
                  <span className="tabular font-serif text-lg font-semibold text-espresso">
                    {slot}
                  </span>
                  <span className="tabular text-xs font-medium text-espresso/60">
                    {covers}/{cap} {t('day.covers')}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={covers}
                  aria-valuemin={0}
                  aria-valuemax={cap}
                  aria-label={`${slot}: ${covers}/${cap}`}
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-linen/60"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </header>
              <ul className="divide-y divide-linen/60">
                {slotBookings.map((b) => {
                  const seen = visits.get(b.id) ?? null;
                  return (
                  <li
                    key={b.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-sand/30 ${
                      b.service_status === 'left' ? 'opacity-55' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-espresso">
                        {b.customer_id ? (
                          <Link href={`/customers/${b.customer_id}`} title={t('cust.open')} className="hover:text-terracotta hover:underline">
                            {b.guest_name}
                          </Link>
                        ) : (
                          b.guest_name
                        )}
                        <span className="tabular text-espresso/50">× {b.party_size}</span>
                        {marksOf(b).map((m) => (
                          <span key={m.key} className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${m.cls}`}>
                            {m.text}
                          </span>
                        ))}
                        {b.table_number && (
                          <span className="rounded-md bg-sand px-1.5 py-0.5 text-xs font-semibold text-espresso/70">
                            {t('bookings.table')} {b.table_number}
                          </span>
                        )}
                        {seen === 0 && (
                          <span className="rounded-md bg-caramel/20 px-1.5 py-0.5 text-xs font-semibold text-terracotta">
                            {t('day.firstVisit')}
                          </span>
                        )}
                        {seen !== null && seen > 0 && (
                          <span className="rounded-md bg-leaf/15 px-1.5 py-0.5 text-xs font-semibold text-leaf">
                            {t('day.visits', { n: String(seen) })}
                          </span>
                        )}
                        {b.reconfirmed_at && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-leaf">
                            <BadgeCheck size={13} aria-hidden />
                            {t('day.reconfirmed')}
                          </span>
                        )}
                      </p>
                      {b.guest_phone && <p className="mt-0.5 text-xs text-espresso/50">{b.guest_phone}</p>}
                      {b.notes && (
                        <p className="mt-1.5 flex w-fit items-start gap-1.5 rounded-lg bg-caramel/10 px-2.5 py-1.5 text-xs text-espresso">
                          <StickyNote size={12} aria-hidden className="mt-0.5 flex-none text-terracotta" />
                          {b.notes}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1">
                        {stepBtn(b, 'time', -1, t('day.earlier'))}
                        {stepBtn(b, 'time', 1, t('day.later'))}
                      </div>
                      <div className="flex items-center gap-1">
                        {stepBtn(b, 'party', -1, t('day.fewer'))}
                        {stepBtn(b, 'party', 1, t('day.more'))}
                      </div>
                      {statusBtn(b, 'arrived', t('day.arrived'))}
                      {statusBtn(b, 'seated', t('day.seated'))}
                      {statusBtn(b, 'left', t('day.left'))}
                      {statusBtn(b, 'no_show', t('day.noshow'))}
                      <Link
                        href={`/bookings/${b.id}/edit`}
                        aria-label={t('bookings.edit')}
                        className="ml-1 flex min-h-9 min-w-9 items-center justify-center rounded-full text-caramel transition hover:bg-sand hover:text-terracotta"
                      >
                        <Pencil size={15} aria-hidden />
                      </Link>
                    </div>
                  </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      )}

      {cancelled.length > 0 && (
        <div className="mt-8">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-espresso/40">
            {t('status.cancelled')}
          </h2>
          <ul className="mt-2 space-y-1">
            {cancelled.map((b) => (
              <li key={b.id} className="text-sm text-espresso/40 line-through">
                {normalizeSlot(b.time_slot)} — {b.guest_name} × {b.party_size}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
