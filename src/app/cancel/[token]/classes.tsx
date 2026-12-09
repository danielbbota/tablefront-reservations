import { redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeSlot, nowInTimezone } from '@/lib/availability';
import { fillFromWaitlist } from '@/lib/classes/data';
import { sendClassCancellation } from '@/lib/classes/email';
import { canCancelOnline, minutesUntilStart } from '@/lib/classes/logic';
import { asLang, getT, LOCALE } from '@/lib/i18n';
import { classSettingsOf, type ClassBooking, type ClassSession, type Restaurant, type Staff } from '@/lib/types';

/**
 * A student gives up their place in a class (or leaves its waiting list),
 * through the same /cancel/<token> link as every other product. The freed
 * place goes straight to the first person on the waiting list.
 */

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-cream px-4">
      <div className="tf-rise w-full max-w-md rounded-2xl border border-linen bg-white p-8 shadow-lift">
        {children}
      </div>
    </main>
  );
}

export async function ClassCancel({
  token,
  booking,
  done,
}: {
  token: string;
  booking: ClassBooking;
  done: boolean;
}) {
  const supabase = createAdminClient();
  const [{ data: business }, { data: session }] = await Promise.all([
    supabase.from('restaurants').select('*').eq('id', booking.restaurant_id).single<Restaurant>(),
    supabase.from('class_sessions').select('*').eq('id', booking.session_id).maybeSingle<ClassSession>(),
  ]);
  const lang = asLang(booking.guest_lang);
  const t = getT(lang);
  if (!business || !session) {
    return (
      <Card>
        <p className="text-sm text-espresso">{t('cancel.notFound')}</p>
      </Card>
    );
  }

  const { data: teacher } = session.staff_id
    ? await supabase.from('staff').select('name').eq('id', session.staff_id).maybeSingle<Pick<Staff, 'name'>>()
    : { data: null };

  const [y, m, d] = session.date.split('-').map(Number);
  const dateLabel = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const title = <h1 className="font-serif text-xl font-semibold text-espresso">{t('cancel.cls.title')}</h1>;
  const summary = (
    <div className="mt-4 space-y-1 rounded-lg bg-sand/60 p-4 text-sm text-espresso">
      <p className="font-serif text-base font-semibold">{business.name}</p>
      <p>
        {session.class_name}
        {teacher?.name ? ` · ${teacher.name}` : ''}
      </p>
      <p>
        {dateLabel} · {normalizeSlot(session.start_time)}–{normalizeSlot(session.end_time)}
      </p>
      <p className="text-espresso/70">{booking.guest_name}</p>
    </div>
  );
  const note = (text: string, tone: 'ok' | 'plain' = 'plain') => (
    <Card>
      {title}
      <p
        className={
          tone === 'ok'
            ? 'mt-3 rounded-lg bg-leaf/10 px-4 py-3 text-sm text-leaf'
            : 'mt-3 text-sm text-espresso/70'
        }
      >
        {text}
      </p>
      {summary}
    </Card>
  );

  if (done || booking.status === 'cancelled') {
    return note(done ? t('cancel.cls.done') : t('cancel.cls.already'), 'ok');
  }
  if (session.status === 'cancelled') return note(t('cancel.cls.sessionCancelled', { business: business.name }));

  const clock = nowInTimezone(business.timezone);
  if (minutesUntilStart(session, clock) <= 0) return note(t('cancel.cls.past'));
  // The cut-off protects the studio from last-minute empty places; leaving
  // the waiting list harms nobody and is always allowed.
  if (booking.status === 'confirmed' && !canCancelOnline(session, clock, classSettingsOf(business))) {
    return note(t('cancel.cls.tooLate', { business: business.name }));
  }

  async function cancelPlace() {
    'use server';
    const supabase = createAdminClient();
    const { data: before } = await supabase
      .from('class_bookings')
      .select('*')
      .eq('cancel_token', token)
      .maybeSingle<ClassBooking>();
    if (!before || before.status === 'cancelled') redirect(`/cancel/${token}?done=1`);

    const [{ data: rest }, { data: sess }] = await Promise.all([
      supabase.from('restaurants').select('*').eq('id', before.restaurant_id).single<Restaurant>(),
      supabase.from('class_sessions').select('*').eq('id', before.session_id).maybeSingle<ClassSession>(),
    ]);
    if (!rest || !sess) redirect(`/cancel/${token}`);

    // The page may have been open for a while: check the cut-off again.
    const now = nowInTimezone(rest.timezone);
    if (before.status === 'confirmed' && !canCancelOnline(sess, now, classSettingsOf(rest))) {
      redirect(`/cancel/${token}`);
    }

    // Re-read under the token and only flip a live place.
    const { data: fresh } = await supabase
      .from('class_bookings')
      .update({ status: 'cancelled' })
      .eq('cancel_token', token)
      .in('status', ['confirmed', 'waitlisted'])
      .select()
      .maybeSingle<ClassBooking>();

    if (fresh) {
      const { data: who } = sess.staff_id
        ? await supabase.from('staff').select('name').eq('id', sess.staff_id).maybeSingle<Pick<Staff, 'name'>>()
        : { data: null };
      await sendClassCancellation(rest, sess, fresh, who?.name);
      if (before.status === 'confirmed') await fillFromWaitlist(rest, sess, who?.name);
    }
    redirect(`/cancel/${token}?done=1`);
  }

  return (
    <Card>
      {title}
      <p className="mt-2 text-sm text-espresso/70">
        {t(booking.status === 'waitlisted' ? 'cancel.cls.introWaitlist' : 'cancel.cls.intro', {
          business: business.name,
        })}
      </p>
      {summary}
      <form action={cancelPlace} className="mt-5">
        <button className="min-h-11 w-full rounded-lg bg-wine px-4 py-2.5 text-sm font-semibold text-cream transition hover:opacity-90 active:scale-[0.985]">
          {t('cancel.cls.confirm')}
        </button>
      </form>
    </Card>
  );
}
