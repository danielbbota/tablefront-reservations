'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BedDouble,
  CalendarDays,
  CalendarRange as MonthIcon,
  CalendarRange,
  ClipboardList,
  Dumbbell,
  GraduationCap,
  Map,
  Plus,
  Scissors,
  Settings,
  Users,
  UtensilsCrossed,
  Wallet,
  ChartColumn,
  Contact,
} from 'lucide-react';

const ICONS = {
  day: CalendarDays,
  month: MonthIcon,
  list: ClipboardList,
  plus: Plus,
  map: Map,
  menu: UtensilsCrossed,
  settings: Settings,
  calendar: CalendarRange,
  units: BedDouble,
  services: Scissors,
  team: Users,
  classes: Dumbbell,
  students: GraduationCap,
  fees: Wallet,
  summary: ChartColumn,
  customers: Contact,
} as const;

export type NavItem = {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  /** Active only on this exact path (for a section's index page). */
  exact?: boolean;
};

function useActiveHref(items: NavItem[]) {
  const pathname = usePathname();
  // Longest match wins, so "/agenda/new" does not also light up "/agenda".
  return items
    .filter(({ href, exact }) => (href === '/' || exact ? pathname === href : pathname.startsWith(href)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

/** Primary nav in the header (md and up): icon + label, visible active state. */
export default function Nav({ items }: { items: NavItem[] }) {
  const activeHref = useActiveHref(items);
  return (
    <nav aria-label="Main" className="hidden flex-wrap items-center gap-1 md:flex">
      {items.map(({ href, label, icon }) => {
        const Icon = ICONS[icon];
        const active = href === activeHref;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={`flex min-h-11 items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? 'bg-espresso text-cream shadow-card'
                : 'text-espresso/65 hover:bg-sand hover:text-espresso'
            }`}
          >
            <Icon size={16} strokeWidth={2} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Primary nav on a phone: a bar fixed to the bottom of the screen (thumb
 * reach, like an app), which scrolls sideways when a product has more
 * sections than fit. Render it OUTSIDE the header: the header's backdrop
 * filter would otherwise become the containing block of this fixed bar.
 */
export function MobileNav({ items }: { items: NavItem[] }) {
  const activeHref = useActiveHref(items);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-linen bg-cream/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] shadow-[0_-6px_24px_rgb(26_18_8/0.08)] backdrop-blur-md md:hidden print:hidden"
    >
      <ul className="flex snap-x overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map(({ href, label, icon }) => {
          const Icon = ICONS[icon];
          const active = href === activeHref;
          return (
            <li key={href} className="min-w-[4.5rem] flex-1 snap-start">
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                ref={active ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : undefined}
                className={`flex h-full min-h-[3.75rem] flex-col items-center gap-1 px-1 pb-1.5 pt-2 text-center text-[11px] font-medium leading-tight ${
                  active ? 'text-espresso' : 'text-espresso/55'
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-espresso text-cream' : ''
                  }`}
                >
                  <Icon size={18} strokeWidth={2} aria-hidden />
                </span>
                <span className="line-clamp-2 max-w-full [overflow-wrap:anywhere]">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
