import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { asLang, getT } from '@/lib/i18n';
import { reconfirmByToken } from '@/lib/reconfirm';
import type { Booking, Restaurant } from '@/lib/types';

/**
 * Public, tokenized "yes, we are still coming" page — no login. Reached from
 * the reminder email; the unguessable cancel_token is the credential, the same
 * one /cancel/[token] uses. Confirming needs a button press (a server action),
 * never the page load, so a mail scanner opening the link confirms nothing.
 */
export default async function ConfirmPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const { token } = await params;
  const { done } = await searchParams;

  const card = (children: React.ReactNode) => (
    <main className="flex min-h-screen items-center justify-center bg-cream px-4">
      <div className="tf-rise w-full max-w-md rounded-2xl border border-linen bg-white p-8 shadow-lift">
        {children}
      </div>
    </main>
  );
  const notFound = card(<p className="text-sm text-espresso">{getT('en')('cancel.notFound')}</p>);

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return notFound;

  const supabase = createAdminClient();
  const { data: booking } = await supabase
    .from('bookings')
    .select('*')
    .eq('cancel_token', token)
    .maybeSingle<Booking>();
  if (!booking) return notFound;

  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('*')
    .eq('id', booking.restaurant_id)
    .single<Restaurant>();
  if (!restaurant) return notFound;

  const t = getT(asLang(booking.guest_lang));
  const title = <h1 className="font-serif text-xl font-semibold text-espresso">{t('confirm.title')}</h1>;
  const summary = (
    <div className="mt-4 space-y-1 rounded-lg bg-sand/60 p-4 text-sm text-espresso">
      <p className="font-serif text-base font-semibold">{restaurant.name}</p>
      <p>
        {booking.date} · {normalizeSlot(booking.time_slot)} · {booking.party_size}
      </p>
      <p className="text-espresso/60">{booking.guest_name}</p>
    </div>
  );

  if (booking.status === 'cancelled') {
    return card(
      <>
        {title}
        <p className="mt-3 text-sm text-espresso/70">{t('confirm.cancelled')}</p>
        {summary}
      </>
    );
  }
  if (booking.date < nowInTimezone(restaurant.timezone).date) {
    return card(
      <>
        {title}
        <p className="mt-3 text-sm text-espresso/70">{t('confirm.past')}</p>
        {summary}
      </>
    );
  }
  if (done || booking.reconfirmed_at) {
    return card(
      <>
        {title}
        <p className="mt-3 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf">{t('confirm.done')}</p>
        {summary}
      </>
    );
  }

  async function confirmBooking() {
    'use server';
    await reconfirmByToken(token);
    redirect(`/confirm/${token}?done=1`);
  }

  return card(
    <>
      {title}
      <p className="mt-2 text-sm text-espresso/70">{t('confirm.intro', { restaurant: restaurant.name })}</p>
      {summary}
      <form action={confirmBooking} className="mt-5">
        <button className="min-h-11 w-full rounded-lg bg-leaf px-4 py-2.5 text-sm font-semibold text-cream transition hover:opacity-90 active:scale-[0.985]">
          {t('confirm.button')}
        </button>
      </form>
      <Link
        href={`/cancel/${token}`}
        className="mt-4 block min-h-11 content-center text-center text-sm font-medium text-wine underline-offset-2 hover:underline"
      >
        {t('confirm.cancelInstead')}
      </Link>
    </>
  );
}
