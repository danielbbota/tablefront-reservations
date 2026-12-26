import { corsJson } from './cors';
import type { Lang } from './types';

/**
 * The customer base (migration 0012): one record per person per business,
 * linked to table bookings, appointments and stays by a database trigger.
 */

/** The database refused an online reservation from a blocked contact. */
export function isCustomerBlocked(error: { message?: string } | null | undefined): boolean {
  return !!error?.message?.includes('CUSTOMER_BLOCKED');
}

/** What a blocked guest reads: no reason, no "blocked", just "contact us". */
export const CONTACT_US: Record<Lang, string> = {
  en: 'We could not complete this reservation online. Please contact us directly.',
  pt: 'Não foi possível concluir esta reserva online. Por favor contacte-nos diretamente.',
  de: 'Diese Reservierung konnte online nicht abgeschlossen werden. Bitte kontaktieren Sie uns direkt.',
  fr: "Cette réservation n'a pas pu être finalisée en ligne. Veuillez nous contacter directement.",
};

export function contactUsResponse(lang: unknown) {
  const l: Lang = lang === 'pt' || lang === 'de' || lang === 'fr' ? lang : 'en';
  return corsJson({ error: CONTACT_US[l], code: 'CONTACT_BUSINESS' }, 403);
}

export type BlockLevel = 'none' | 'warn' | 'blocked';

export function asBlockLevel(value: unknown): BlockLevel {
  return value === 'warn' || value === 'blocked' ? value : 'none';
}

/** A regular: someone who has come at least this many times. */
export const REGULAR_VISITS = 3;
