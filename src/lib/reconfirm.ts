import 'server-only';
import { createAdminClient } from './supabase/admin';

/**
 * Stamp a still-confirmed booking as reconfirmed by its guest, once. The
 * unguessable cancel_token from the reminder email is the credential.
 * Returns whether this call was the one that confirmed it.
 */
export async function reconfirmByToken(token: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from('bookings')
    .update({ reconfirmed_at: new Date().toISOString() })
    .eq('cancel_token', token)
    .eq('status', 'confirmed')
    .is('reconfirmed_at', null)
    .select('id')
    .maybeSingle<{ id: string }>();
  return !!data;
}
