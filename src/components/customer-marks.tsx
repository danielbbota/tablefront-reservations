import { REGULAR_VISITS } from '@/lib/customers';
import type { TKey } from '@/lib/i18n';
import type { Customer, CustomerStats } from '@/lib/types';

type T = (key: TKey, vars?: Record<string, string>) => string;

export type CustomerMark = { key: string; text: string; cls: string };

const pill = 'whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-semibold';

/**
 * The marks a team reads at a glance next to a customer's name: blocked or
 * warning, VIP, regular, and how often they did not show up. Nothing for an
 * ordinary customer.
 */
export function customerMarks({
  customer,
  stats,
  t,
  regular = true,
}: {
  customer: Pick<Customer, 'vip' | 'block_level' | 'block_reason'>;
  stats?: Pick<CustomerStats, 'visits' | 'no_shows'> | null;
  t: T;
  /** Off where the visit count is already shown next to the name. */
  regular?: boolean;
}) {
  const noShows = stats?.no_shows ?? 0;
  const marks = [
    customer.block_level === 'blocked' && { key: 'blocked', text: t('cust.badge.blocked'), cls: 'bg-wine text-cream' },
    customer.block_level === 'warn' && { key: 'warn', text: t('cust.badge.warn'), cls: 'bg-wine/10 text-wine' },
    customer.vip && { key: 'vip', text: t('cust.badge.vip'), cls: 'bg-caramel/25 text-espresso' },
    regular && (stats?.visits ?? 0) >= REGULAR_VISITS && { key: 'regular', text: t('cust.badge.regular'), cls: 'bg-leaf/15 text-leaf' },
    noShows > 0 && {
      key: 'noshow',
      text: noShows === 1 ? t('cust.noShows1') : t('cust.noShowsN', { n: String(noShows) }),
      cls: 'bg-wine/10 text-wine',
    },
  ].filter((m): m is CustomerMark => !!m);
  return marks;
}

export default function CustomerMarks(props: Parameters<typeof customerMarks>[0] & { className?: string }) {
  const marks = customerMarks(props);
  const { customer, className = '' } = props;
  if (!marks.length) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 align-middle ${className}`}>
      {marks.map((m) => (
        <span
          key={m.key}
          title={m.key === 'blocked' || m.key === 'warn' ? (customer.block_reason ?? undefined) : undefined}
          className={`${pill} ${m.cls}`}
        >
          {m.text}
        </span>
      ))}
    </span>
  );
}
