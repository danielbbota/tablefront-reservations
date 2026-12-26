import Link from 'next/link';
import { ChevronRight, Contact } from 'lucide-react';
import CustomerMarks from '@/components/customer-marks';
import { createServerSupabase } from '@/lib/supabase/server';
import type { TKey } from '@/lib/i18n';
import type { Customer, CustomerStats } from '@/lib/types';

/**
 * On a reservation's page: who this customer is to the business (marks and
 * number of visits), linking to their record. Nothing for a walk-in.
 */
export default async function CustomerStrip({
  customerId,
  t,
  className = '',
}: {
  customerId: string | null | undefined;
  t: (key: TKey, vars?: Record<string, string>) => string;
  className?: string;
}) {
  if (!customerId) return null;
  const supabase = await createServerSupabase();
  const [{ data: customer }, { data: stats }] = await Promise.all([
    supabase.from('customers').select('*').eq('id', customerId).maybeSingle<Customer>(),
    supabase.from('customer_stats').select('*').eq('customer_id', customerId).maybeSingle<CustomerStats>(),
  ]);
  if (!customer) return null;
  return (
    <Link
      href={`/customers/${customer.id}`}
      className={`flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-4 py-2.5 text-sm transition hover:border-caramel ${
        customer.block_level === 'none' ? 'border-linen bg-white' : 'border-wine/40 bg-wine/5'
      } ${className}`}
    >
      <Contact size={16} aria-hidden className="shrink-0 text-caramel" />
      <span className="font-semibold text-espresso">{t('cust.open')}</span>
      <span className="tabular text-espresso/60">
        {stats?.visits ?? 0} {t('cust.col.visits').toLowerCase()}
      </span>
      <CustomerMarks customer={customer} stats={stats} t={t} regular={false} />
      {customer.block_level !== 'none' && customer.block_reason && (
        <span className="w-full text-xs text-wine">{customer.block_reason}</span>
      )}
      <ChevronRight size={16} aria-hidden className="ml-auto shrink-0 text-espresso/40" />
    </Link>
  );
}
