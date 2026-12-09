import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { CORS_HEADERS, corsJson, corsPreflight } from '@/lib/cors';
import { asLang, getT, type TKey } from '@/lib/i18n';
import {
  MENU_ALLERGENS,
  MENU_TAGS,
  buildPublicMenu,
  type MenuItem,
  type MenuSection,
} from '@/lib/menu';
import { formatMoney } from '@/lib/money';
import { businessTypeOf, currencyOf, type Restaurant } from '@/lib/types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

export async function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/public/menu?restaurant=<id or slug>&lang=<en|pt|de|fr>
 *
 * The restaurant's menu as the owner keeps it in the dashboard: visible
 * sections in order, each with its available dishes (name, description,
 * price, photo URL, labels, allergens). Texts come in `lang` when the owner
 * translated them, otherwise in the restaurant's own language.
 *
 * Read by the restaurant's website (server-side fetch or widget-menu.js).
 * Cached for a minute at the edge: a change in the dashboard is live on the
 * website within about a minute.
 */
export async function GET(req: NextRequest) {
  const key = (req.nextUrl.searchParams.get('restaurant') ?? '').trim();
  if (!key) return corsJson({ error: 'restaurant is required' }, 400);
  const byId = UUID_RE.test(key);
  if (!byId && !SLUG_RE.test(key)) return corsJson({ error: 'Restaurant not found' }, 404);

  const supabase = createAdminClient();
  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('*')
    .eq(byId ? 'id' : 'slug', key)
    .maybeSingle<Restaurant>();
  if (!restaurant || businessTypeOf(restaurant) !== 'restaurant') {
    return corsJson({ error: 'Restaurant not found' }, 404);
  }

  const baseLang = asLang(restaurant.language);
  const requested = req.nextUrl.searchParams.get('lang');
  const lang = requested && ['en', 'pt', 'de', 'fr'].includes(requested) ? asLang(requested) : baseLang;
  const currency = currencyOf(restaurant);

  const [{ data: sections }, { data: items }] = await Promise.all([
    supabase.from('menu_sections').select('*').eq('restaurant_id', restaurant.id).returns<MenuSection[]>(),
    supabase.from('menu_items').select('*').eq('restaurant_id', restaurant.id).returns<MenuItem[]>(),
  ]);

  const t = getT(lang);
  const labels = (prefix: string, keys: readonly string[]) =>
    Object.fromEntries(keys.map((k) => [k, t(`${prefix}.${k}` as TKey)]));

  return NextResponse.json(
    {
      restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
      language: lang,
      currency,
      sections: buildPublicMenu(sections ?? [], items ?? [], {
        lang,
        baseLang,
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
        formatPrice: (cents) => formatMoney(cents, currency, lang),
      }),
      labels: {
        tags: labels('menu.tag', MENU_TAGS),
        allergens: labels('menu.allergen', MENU_ALLERGENS),
        allergensTitle: t('menu.allergens'),
      },
    },
    {
      headers: {
        ...CORS_HEADERS,
        // Browsers always ask again; the CDN answers from a copy for a minute.
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'CDN-Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      },
    }
  );
}
