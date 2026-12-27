import CustomerStrip from '@/components/customer-strip';
import { notFound } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { leaveIfNotRestaurant } from '@/lib/business';
import { updateBooking } from '@/app/actions';
import { normalizeSlot } from '@/lib/availability';
import { asLang, getT } from '@/lib/i18n';
import type { Booking, BookingTable, FloorTable, FloorZone, Restaurant } from '@/lib/types';
import DateField from '@/app/(dashboard)/date-field';

const input =
  'mt-1 w-full rounded-lg border border-linen bg-white px-3 py-2.5 text-sm text-espresso focus:border-caramel focus:outline-none focus:ring-2 focus:ring-caramel/30';
const label = 'block text-sm font-medium text-espresso';

export default async function EditBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;

  const supabase = await createServerSupabase();
  const [{ data: restaurant }, { data: booking }, { data: zones }, { data: floorTables }, { data: link }] =
    await Promise.all([
      supabase.from('restaurants').select('*').single<Restaurant>(),
      supabase.from('bookings').select('*').eq('id', id).maybeSingle<Booking>(),
      supabase.from('floor_zones').select('*').order('sort').returns<FloorZone[]>(),
      supabase.from('floor_tables').select('*').returns<FloorTable[]>(),
      supabase
        .from('booking_tables')
        .select('table_id')
        .eq('booking_id', id)
        .limit(1)
        .maybeSingle<Pick<BookingTable, 'table_id'>>(),
    ]);
  leaveIfNotRestaurant(restaurant);
  if (!booking) notFound(); // RLS also hides other restaurants' bookings
  const t = getT(asLang(restaurant?.language));
  const hasFloor = (floorTables ?? []).length > 0;

  return (
    <div className="tf-rise max-w-lg">
      <h1 className="font-serif text-2xl font-semibold text-espresso">{t('edit.title')}</h1>
      <p className="mt-1.5 text-sm text-espresso/60">
        {booking.guest_name} — {booking.date}, {normalizeSlot(booking.time_slot)}
      </p>
      <CustomerStrip customerId={booking.customer_id} t={t} className="mt-4" />

      {error && (
        <p className="mt-4 rounded-lg bg-wine/10 px-4 py-2.5 text-sm text-wine">{error}</p>
      )}

      <form
        action={updateBooking.bind(null, booking.id)}
        className="mt-6 space-y-4 rounded-2xl border border-linen bg-white p-6 shadow-card"
      >
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="date" className={label}>{t('form.date')}</label>
            <DateField id="date" name="date"  required defaultValue={booking.date} className={input} />
          </div>
          <div>
            <label htmlFor="time" className={label}>{t('form.time')}</label>
            <input
              id="time"
              name="time"
              type="time"
              required
              defaultValue={normalizeSlot(booking.time_slot)}
              step={(restaurant?.slot_interval_minutes ?? 30) * 60}
              className={input}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="partySize" className={label}>{t('form.party')}</label>
            <input
              id="partySize"
              name="partySize"
              type="number"
              min={1}
              max={50}
              required
              defaultValue={booking.party_size}
              className={input}
            />
          </div>
          <div>
            <label htmlFor="table" className={label}>{t('form.table')}</label>
            {hasFloor ? (
              <select id="table" name="tableId" defaultValue={link?.table_id ?? ''} className={input}>
                <option value="">—</option>
                {(zones ?? []).map((z) => (
                  <optgroup key={z.id} label={z.name}>
                    {(floorTables ?? [])
                      .filter((ft) => ft.zone_id === z.id)
                      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
                      .map((ft) => (
                        <option key={ft.id} value={ft.id}>
                          {ft.name} · {ft.seats}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            ) : (
              <input id="table" name="table" defaultValue={booking.table_number ?? ''} className={input} />
            )}
          </div>
        </div>
        <div>
          <label htmlFor="name" className={label}>{t('form.name')}</label>
          <input id="name" name="name" required defaultValue={booking.guest_name} className={input} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="phone" className={label}>{t('form.phone')}</label>
            <input id="phone" name="phone" defaultValue={booking.guest_phone} className={input} />
          </div>
          <div>
            <label htmlFor="email" className={label}>{t('form.email')}</label>
            <input id="email" name="email" type="email" defaultValue={booking.guest_email} className={input} />
          </div>
        </div>
        <div>
          <label htmlFor="notes" className={label}>{t('form.notes')}</label>
          <textarea id="notes" name="notes" rows={2} defaultValue={booking.notes ?? ''} className={input} />
        </div>
        <button className="min-h-11 w-full rounded-lg bg-espresso px-4 py-2.5 text-sm font-semibold text-cream transition hover:bg-terracotta active:scale-[0.99]">
          {t('form.save')}
        </button>
      </form>
    </div>
  );
}
