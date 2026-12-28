'use client';

import { useState } from 'react';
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
  ShoppingBag,
  Contact,
  Ellipsis,
  X,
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
  orders: ShoppingBag,
  customers: Contact,
} as const;

export type NavItem = {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  /** Active only on this exact path (for a section's index page). */
  exact?: boolean;
  /** One of the four sections kept on the phone's bottom bar. */
  primary?: boolean;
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

const BAR = 4;

/**
 * Primary nav on a phone: a bar fixed to the bottom of the screen (thumb
 * reach, like an app). It never scrolls sideways: four sections stay on the
 * bar and the rest open from "More". Render it OUTSIDE the header: the
 * header's backdrop filter would otherwise become the containing block of
 * this fixed bar.
 */
export function MobileNav({ items, moreLabel }: { items: NavItem[]; moreLabel: string }) {
  const activeHref = useActiveHref(items);
  const [open, setOpen] = useState(false);
  const flagged = items.filter((i) => i.primary);
  const onBar = items.length <= BAR + 1 ? items : (flagged.length === BAR ? flagged : items.slice(0, BAR));
  const rest = items.filter((i) => !onBar.includes(i));
  const restActive = rest.some((i) => i.href === activeHref);

  const tab = (active: boolean) =>
    `flex h-full min-h-[3.75rem] w-full flex-col items-center gap-1 px-0.5 pb-1.5 pt-2 text-center text-[10.5px] font-medium leading-tight tracking-tight ${
      active ? 'text-espresso' : 'text-espresso/55'
    }`;
  const pill = (active: boolean) =>
    `flex h-7 w-12 items-center justify-center rounded-full transition-colors ${active ? 'bg-espresso text-cream' : ''}`;

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden print:hidden">
          <button
            type="button"
            aria-label={moreLabel}
            onClick={() => setOpen(false)}
            className="absolute inset-0 h-full w-full cursor-default bg-espresso/35"
          />
          <div
            id="mobile-more"
            role="dialog"
            aria-label={moreLabel}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
            className="absolute inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] rounded-t-3xl border-t border-linen bg-cream p-3 pb-4 shadow-[0_-12px_32px_rgb(26_18_8/0.18)]"
          >
            <div className="flex items-center justify-between px-2 pb-1">
              <p className="font-serif text-lg font-semibold text-espresso">{moreLabel}</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="×"
                className="flex h-11 w-11 items-center justify-center rounded-full text-espresso/60"
              >
                <X size={18} aria-hidden />
              </button>
            </div>
            <ul className="grid grid-cols-2 gap-2">
              {rest.map(({ href, label, icon }) => {
                const Icon = ICONS[icon];
                const active = href === activeHref;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-14 items-center gap-3 rounded-2xl border px-4 text-sm font-medium ${
                        active ? 'border-espresso bg-espresso text-cream' : 'border-linen bg-white text-espresso'
                      }`}
                    >
                      <Icon size={18} strokeWidth={2} aria-hidden className="flex-none" />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-linen bg-cream/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] shadow-[0_-6px_24px_rgb(26_18_8/0.08)] backdrop-blur-md md:hidden print:hidden"
      >
        <ul className="flex">
          {onBar.map(({ href, label, icon }) => {
            const Icon = ICONS[icon];
            const active = !open && href === activeHref;
            return (
              <li key={href} className="min-w-0 flex-1 basis-0">
                <Link href={href} onClick={() => setOpen(false)} aria-current={active ? 'page' : undefined} className={tab(active)}>
                  <span className={pill(active)}>
                    <Icon size={18} strokeWidth={2} aria-hidden />
                  </span>
                  <span className="line-clamp-2 max-w-full [overflow-wrap:anywhere]">{label}</span>
                </Link>
              </li>
            );
          })}
          {rest.length > 0 && (
            <li className="min-w-0 flex-1 basis-0">
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-controls="mobile-more"
                className={tab(open || restActive)}
              >
                <span className={pill(open || restActive)}>
                  <Ellipsis size={18} strokeWidth={2} aria-hidden />
                </span>
                <span className="line-clamp-2 max-w-full">{moreLabel}</span>
              </button>
            </li>
          )}
        </ul>
      </nav>
    </>
  );
}
