import 'server-only';
import { normalizeSlot } from '../availability';
import { appUrl, send } from '../email';
import { asLang, getT, LOCALE } from '../i18n';
import type { ClassBooking, ClassSession, Lang, Restaurant } from '../types';

/**
 * Emails for the group-classes product. Plain text like the others: student
 * emails follow the language the student booked in and carry the cancel
 * link; the studio's email follows the business's language. Every sender
 * swallows its own errors (see send()), so an email can never fail a booking.
 */

type SessionInfo = Pick<
  ClassSession,
  'date' | 'start_time' | 'end_time' | 'class_name' | 'location' | 'notes'
>;

export function formatClassWhen(lang: Lang, session: Pick<ClassSession, 'date' | 'start_time' | 'end_time'>): string {
  const t = getT(lang);
  const [y, m, d] = session.date.split('-').map(Number);
  const dateStr = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(LOCALE[lang], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `${dateStr} ${t('email.at')} ${normalizeSlot(session.start_time)}–${normalizeSlot(session.end_time)}`;
}

function summary(lang: Lang, session: SessionInfo, booking: ClassBooking, teacher?: string | null): string {
  const t = getT(lang);
  return [
    `${t('cls.class')}: ${session.class_name}`,
    `${t('email.when')}: ${formatClassWhen(lang, session)}`,
    teacher ? `${t('cls.teacher')}: ${teacher}` : null,
    session.location ? `${t('cls.room')}: ${session.location}` : null,
    session.notes ? `${t('email.notes')}: ${session.notes}` : null,
    `${t('email.name')}: ${booking.guest_name}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const cancelUrl = (booking: ClassBooking) => `${appUrl()}/cancel/${booking.cancel_token}`;

export async function sendClassConfirmation(
  business: Restaurant,
  session: SessionInfo,
  booking: ClassBooking,
  teacher?: string | null
) {
  const lang = asLang(booking.guest_lang);
  const t = getT(lang);
  await send(
    booking.guest_email,
    `${t('cls.email.confirm.subject')} — ${session.class_name}, ${business.name}`,
    `${t('email.confirm.hi')} ${booking.guest_name},\n\n${t('cls.email.confirm.body', {
      business: business.name,
    })}\n\n${summary(lang, session, booking, teacher)}\n\n${t('email.cancelLine')}\n${cancelUrl(
      booking
    )}\n\n${t('email.confirm.bye')}\n${business.name}`
  );
}

export async function sendClassWaitlisted(
  business: Restaurant,
  session: SessionInfo,
  booking: ClassBooking,
  position: number,
  teacher?: string | null
) {
  const lang = asLang(booking.guest_lang);
  const t = getT(lang);
  await send(
    booking.guest_email,
    `${t('cls.email.waitlist.subject')} — ${session.class_name}, ${business.name}`,
    `${t('email.confirm.hi')} ${booking.guest_name},\n\n${t('cls.email.waitlist.body', {
      business: business.name,
      n: String(Math.max(1, position)),
    })}\n\n${summary(lang, session, booking, teacher)}\n\n${t('cls.email.waitlist.leave')}\n${cancelUrl(
      booking
    )}\n\n${business.name}`
  );
}

/** The student moved from the waiting list into the class. */
export async function sendClassPromoted(
  business: Restaurant,
  session: SessionInfo,
  booking: ClassBooking,
  teacher?: string | null
) {
  const lang = asLang(booking.guest_lang);
  const t = getT(lang);
  await send(
    booking.guest_email,
    `${t('cls.email.promoted.subject')} — ${session.class_name}, ${business.name}`,
    `${t('email.confirm.hi')} ${booking.guest_name},\n\n${t('cls.email.promoted.body', {
      business: business.name,
    })}\n\n${summary(lang, session, booking, teacher)}\n\n${t('cls.email.promoted.cantCome')}\n${cancelUrl(
      booking
    )}\n\n${t('email.confirm.bye')}\n${business.name}`
  );
}

/** One student's place was cancelled (by them or by the studio). */
export async function sendClassCancellation(
  business: Restaurant,
  session: SessionInfo,
  booking: ClassBooking,
  teacher?: string | null
) {
  const lang = asLang(booking.guest_lang);
  const t = getT(lang);
  await send(
    booking.guest_email,
    `${t('cls.email.cancel.subject')} — ${session.class_name}, ${business.name}`,
    `${t('email.confirm.hi')} ${booking.guest_name},\n\n${t('cls.email.cancel.body', {
      business: business.name,
    })}\n\n${summary(lang, session, booking, teacher)}\n\n${t('appt.email.cancel.unexpected', {
      business: business.name,
    })}\n\n${business.name}`
  );
}

/** The studio cancelled the whole class. */
export async function sendClassSessionCancelled(
  business: Restaurant,
  session: SessionInfo,
  booking: ClassBooking,
  teacher?: string | null
) {
  const lang = asLang(booking.guest_lang);
  const t = getT(lang);
  await send(
    booking.guest_email,
    `${t('cls.email.sessionCancelled.subject')} — ${session.class_name}, ${business.name}`,
    `${t('email.confirm.hi')} ${booking.guest_name},\n\n${t('cls.email.sessionCancelled.body', {
      business: business.name,
    })}\n\n${summary(lang, session, booking, teacher)}\n\n${business.name}`
  );
}

export async function sendClassReminder(
  business: Restaurant,
  session: SessionInfo,
  booking: ClassBooking,
  teacher?: string | null
) {
  const lang = asLang(booking.guest_lang);
  const t = getT(lang);
  await send(
    booking.guest_email,
    `${t('cls.email.reminder.subject')} — ${business.name}`,
    `${t('email.confirm.hi')} ${booking.guest_name},\n\n${t('cls.email.reminder.body', {
      business: business.name,
    })}\n\n${summary(lang, session, booking, teacher)}\n\n${t('email.cancelLine')}\n${cancelUrl(
      booking
    )}\n\n${t('email.confirm.bye')}\n${business.name}`
  );
}

/** To the studio, only when somebody new books: in the business's language. */
export async function sendClassNewStudentNotice(
  business: Restaurant,
  session: SessionInfo,
  booking: ClassBooking,
  ownerEmail: string,
  teacher?: string | null
) {
  const lang = asLang(business.language);
  const t = getT(lang);
  await send(
    ownerEmail,
    `${t('cls.email.owner.subject')} — ${booking.guest_name}, ${session.class_name}, ${formatClassWhen(
      lang,
      session
    )}`,
    `${t('cls.email.owner.body', { business: business.name })}\n\n${summary(
      lang,
      session,
      booking,
      teacher
    )}\n${t('email.phone')}: ${booking.guest_phone}\n${t('form.email')}: ${booking.guest_email}${
      booking.notes ? `\n${t('email.notes')}: ${booking.notes}` : ''
    }${booking.status === 'waitlisted' ? `\n\n${t('cls.email.owner.waitlisted')}` : ''}\n\n${t(
      'email.owner.manage'
    )}`
  );
}
