import { LogOut } from 'lucide-react';
import { createServerSupabase } from '@/lib/supabase/server';
import { logout } from '@/app/actions';
import { asLang, getT } from '@/lib/i18n';
import { businessTypeOf, type Restaurant } from '@/lib/types';
import Nav, { MobileNav, type NavItem } from './nav';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createServerSupabase();
  // select('*') on purpose: it keeps working whether or not migration 0006
  // (business_type) has been applied yet.
  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('*')
    .single<Restaurant>();
  const t = getT(asLang(restaurant?.language));
  const type = businessTypeOf(restaurant);

  const items: NavItem[] =
    type === 'stays'
      ? [
          { href: '/stays', label: t('nav.stays.calendar'), icon: 'calendar', exact: true },
          { href: '/stays/reservations', label: t('nav.stays.reservations'), icon: 'list' },
          { href: '/stays/new', label: t('nav.stays.new'), icon: 'plus' },
          { href: '/stays/units', label: t('nav.stays.units'), icon: 'units' },
          { href: '/customers', label: t('nav.customers'), icon: 'customers' },
          { href: '/summary', label: t('nav.summary'), icon: 'summary' },
          { href: '/settings', label: t('nav.settings'), icon: 'settings' },
        ]
      : type === 'classes'
        ? [
            { href: '/classes', label: t('nav.classes.timetable'), icon: 'calendar', exact: true },
            { href: '/classes/setup', label: t('nav.classes.setup'), icon: 'classes' },
            { href: '/classes/students', label: t('nav.classes.students'), icon: 'students' },
            { href: '/classes/fees', label: t('nav.classes.fees'), icon: 'fees' },
            { href: '/classes/summary', label: t('nav.classes.summary'), icon: 'summary' },
            { href: '/team', label: t('nav.team'), icon: 'team' },
            { href: '/agenda', label: t('nav.classes.private'), icon: 'day' },
            { href: '/services', label: t('nav.services'), icon: 'services' },
            { href: '/settings', label: t('nav.settings'), icon: 'settings' },
          ]
      : type === 'appointments'
        ? [
            { href: '/agenda', label: t('nav.agenda'), icon: 'calendar', exact: true },
            { href: '/agenda/list', label: t('nav.appts.list'), icon: 'list' },
            { href: '/agenda/new', label: t('nav.appts.new'), icon: 'plus' },
            { href: '/services', label: t('nav.services'), icon: 'services' },
            { href: '/team', label: t('nav.team'), icon: 'team' },
            { href: '/customers', label: t('nav.customers'), icon: 'customers' },
            { href: '/summary', label: t('nav.summary'), icon: 'summary' },
            { href: '/settings', label: t('nav.settings'), icon: 'settings' },
          ]
        : [
            { href: '/day', label: t('nav.day'), icon: 'day', primary: true },
            { href: '/month', label: t('nav.month'), icon: 'month' },
            { href: '/', label: t('nav.bookings'), icon: 'list', primary: true },
            { href: '/bookings/new', label: t('nav.add'), icon: 'plus', primary: true },
            { href: '/customers', label: t('nav.customers'), icon: 'customers', primary: true },
            { href: '/orders', label: t('nav.orders'), icon: 'orders' },
            { href: '/summary', label: t('nav.summary'), icon: 'summary' },
            { href: '/floor-plan', label: t('nav.floor'), icon: 'map' },
            { href: '/menu', label: t('nav.menu'), icon: 'menu' },
            { href: '/settings', label: t('nav.settings'), icon: 'settings' },
          ];
  const name = restaurant?.name ?? 'TableFront';

  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="sticky top-0 z-40 border-b border-linen/80 bg-cream/80 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-x-6 gap-y-2 py-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:flex-wrap md:py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-espresso font-serif text-sm font-semibold text-cream shadow-card"
            >
              {name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 leading-tight">
              <span className="block truncate font-serif text-base font-semibold tracking-tight text-espresso">
                {name}
              </span>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-caramel">
                TableFront
              </span>
            </div>
          </div>

          <Nav items={items} />

          <form action={logout} className="shrink-0">
            <button
              aria-label={t('nav.signout')}
              className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full px-3 py-2 text-sm text-espresso/50 transition-colors hover:bg-sand hover:text-espresso"
            >
              <LogOut size={15} aria-hidden />
              <span className="hidden md:inline">{t('nav.signout')}</span>
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl py-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:py-10">
        {children}
      </main>
      <MobileNav items={items} moreLabel={t('nav.more')} />
      {/* On a phone the footer clears the fixed bottom bar. */}
      <footer className="mx-auto max-w-6xl px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] text-xs text-espresso/40 md:pb-8">
        Powered by TableFront
      </footer>
    </div>
  );
}
