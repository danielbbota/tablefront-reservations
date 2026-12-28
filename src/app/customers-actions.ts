'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { UUID_RE } from '@/lib/appointments/data';
import { asBlockLevel } from '@/lib/customers';
import { asLang, getT } from '@/lib/i18n';
import type { Customer, Restaurant } from '@/lib/types';

/**
 * Back-office actions of the customer base. Everything goes through the
 * owner's cookie client, so RLS scopes it to the owner's own business.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fail(path: string, message: string): never {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

async function context() {
  const supabase = await createServerSupabase();
  const { data: business } = await supabase.from('restaurants').select('*').single<Restaurant>();
  if (!business) redirect('/login');
  return { supabase, t: getT(asLang(business.language)) };
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? '').trim();

function touch() {
  revalidatePath('/customers');
  revalidatePath('/day');
  revalidatePath('/');
}

/** Name, VIP mark, private notes and the block level of one customer. */
export async function saveCustomer(formData: FormData) {
  const { supabase, t } = await context();
  const id = text(formData, 'id');
  if (!UUID_RE.test(id)) redirect('/customers');
  const back = `/customers/${id}`;

  const name = text(formData, 'name');
  if (!name || name.length > 120) fail(back, t('cust.err.name'));
  const level = asBlockLevel(formData.get('blockLevel'));

  // A changed phone or email also moves to the customer's upcoming
  // reservations (migration 0013), so reminders reach the new address.
  const email = text(formData, 'email').toLowerCase();
  const phone = text(formData, 'phone');
  if (email && (!EMAIL_RE.test(email) || email.length > 200)) fail(back, t('cust.err.email'));
  if (phone && (phone.length > 40 || phone.replace(/\D/g, '').length < 6)) fail(back, t('cust.err.phone'));
  if (!email && !phone) fail(back, t('cust.err.contact'));
  const { data: current } = await supabase.from('customers').select('email, phone').eq('id', id).maybeSingle<Pick<Customer, 'email' | 'phone'>>();
  if (!current) redirect('/customers');
  if (current.email !== email || current.phone !== phone) {
    const { error: contactError } = await supabase.rpc('update_customer_contact', {
      p_customer_id: id,
      p_email: email,
      p_phone: phone,
    });
    if (contactError) {
      fail(back, contactError.message.includes('CUSTOMER_CONTACT_TAKEN') ? t('cust.err.taken') : t('cust.err.save'));
    }
  }

  const { data, error } = await supabase
    .from('customers')
    .update({
      name,
      vip: formData.get('vip') === 'on',
      notes: text(formData, 'notes').slice(0, 2000) || null,
      block_level: level,
      block_reason: level === 'none' ? null : text(formData, 'blockReason').slice(0, 500) || null,
    })
    .eq('id', id)
    .select('id')
    .maybeSingle<Pick<Customer, 'id'>>();
  if (error || !data) fail(back, t('cust.err.save'));

  touch();
  redirect(`${back}?saved=1`);
}

/**
 * Erase a customer for a data-protection request. The owner types the name to
 * confirm; the database refuses while there are upcoming reservations.
 */
export async function eraseCustomer(formData: FormData) {
  const { supabase, t } = await context();
  const id = text(formData, 'id');
  if (!UUID_RE.test(id)) redirect('/customers');
  const back = `/customers/${id}`;

  const { data: customer } = await supabase.from('customers').select('name').eq('id', id).maybeSingle<Pick<Customer, 'name'>>();
  if (!customer) redirect('/customers');
  if (text(formData, 'confirm').toLowerCase() !== customer.name.trim().toLowerCase()) fail(back, t('cust.err.confirm'));

  const { error } = await supabase.rpc('erase_customer', { p_customer_id: id });
  if (error) fail(back, error.message.includes('CUSTOMER_HAS_UPCOMING') ? t('cust.err.upcoming') : t('cust.err.erase'));

  touch();
  redirect('/customers?erased=1');
}
