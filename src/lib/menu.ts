import type { Lang } from './types';

/**
 * The editable menu (migration 0010): sections and dishes the owner keeps in
 * the dashboard, read by the restaurant's website through /api/public/menu.
 * Pure helpers only: safe to import from client components and tests.
 */

export const MENU_LANGS: Lang[] = ['pt', 'en', 'de', 'fr'];

/** Storage bucket that holds the dish photos (public read). */
export const MENU_BUCKET = 'menu';

export const MENU_TAGS = ['vegetarian', 'vegan', 'spicy', 'house'] as const;
export type MenuTag = (typeof MENU_TAGS)[number];

/** The 14 allergens of EU Regulation 1169/2011, in its order. */
export const MENU_ALLERGENS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soy',
  'milk',
  'nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
] as const;
export type MenuAllergen = (typeof MENU_ALLERGENS)[number];

export type MenuText = { name?: string; description?: string };
export type MenuTranslations = Partial<Record<Lang, MenuText>>;

export type MenuSection = {
  id: string;
  restaurant_id: string;
  name: string;
  description: string | null;
  translations: MenuTranslations;
  active: boolean;
  sort: number;
};

export type MenuItem = {
  id: string;
  restaurant_id: string;
  section_id: string;
  name: string;
  description: string | null;
  translations: MenuTranslations;
  price_cents: number | null;
  photo_path: string | null;
  tags: string[];
  allergens: string[];
  available: boolean;
  sort: number;
};

/**
 * Name and description in `lang`. A missing translation falls back to the
 * text the owner wrote in the business's own language, field by field.
 */
export function localized(
  row: Pick<MenuSection, 'name' | 'description' | 'translations'>,
  lang: Lang,
  baseLang: Lang
): { name: string; description: string | null } {
  const tr = lang === baseLang ? undefined : row.translations?.[lang];
  return {
    name: tr?.name?.trim() || row.name,
    description: tr?.description?.trim() || row.description || null,
  };
}

/** Translations from a form: only languages other than the base, only filled fields. */
export function cleanTranslations(
  input: Partial<Record<Lang, MenuText>>,
  baseLang: Lang,
  limits: { name: number; description: number }
): MenuTranslations {
  const out: MenuTranslations = {};
  for (const lang of MENU_LANGS) {
    if (lang === baseLang) continue;
    const name = (input[lang]?.name ?? '').trim().slice(0, limits.name);
    const description = (input[lang]?.description ?? '').trim().slice(0, limits.description);
    if (name || description) {
      out[lang] = { ...(name ? { name } : {}), ...(description ? { description } : {}) };
    }
  }
  return out;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PHOTO_PATH_RE = new RegExp(`^(${UUID})/${UUID}\\.(webp|jpg|png)$`);

/** A photo path is only ever accepted when it sits in the business's own folder. */
export function isOwnPhotoPath(path: string, restaurantId: string): boolean {
  const match = PHOTO_PATH_RE.exec(path);
  return !!match && match[1] === restaurantId;
}

/** Public URL of a dish photo. `supabaseUrl` is NEXT_PUBLIC_SUPABASE_URL. */
export function menuPhotoUrl(supabaseUrl: string | undefined, path: string | null | undefined): string | null {
  if (!path || !supabaseUrl) return null;
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${MENU_BUCKET}/${path}`;
}

export const onlyKnown = <T extends string>(values: string[], known: readonly T[]): T[] =>
  known.filter((k) => values.includes(k));

export type PublicMenuItem = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number | null;
  price: string | null;
  photo: string | null;
  tags: MenuTag[];
  allergens: MenuAllergen[];
};

export type PublicMenuSection = {
  id: string;
  name: string;
  description: string | null;
  items: PublicMenuItem[];
};

/**
 * What the website gets: active sections in order, each with its available
 * dishes in order; a section with nothing to show is left out.
 */
export function buildPublicMenu(
  sections: MenuSection[],
  items: MenuItem[],
  opts: {
    lang: Lang;
    baseLang: Lang;
    supabaseUrl: string | undefined;
    formatPrice: (cents: number) => string;
  }
): PublicMenuSection[] {
  const bySort = <T extends { sort: number; name: string }>(a: T, b: T) =>
    a.sort - b.sort || a.name.localeCompare(b.name);
  return sections
    .filter((s) => s.active)
    .sort(bySort)
    .map((section) => ({
      id: section.id,
      ...localized(section, opts.lang, opts.baseLang),
      items: items
        .filter((i) => i.section_id === section.id && i.available)
        .sort(bySort)
        .map((item) => ({
          id: item.id,
          ...localized(item, opts.lang, opts.baseLang),
          priceCents: item.price_cents,
          price: item.price_cents === null ? null : opts.formatPrice(item.price_cents),
          photo: menuPhotoUrl(opts.supabaseUrl, item.photo_path),
          tags: onlyKnown(item.tags ?? [], MENU_TAGS),
          allergens: onlyKnown(item.allergens ?? [], MENU_ALLERGENS),
        })),
    }))
    .filter((section) => section.items.length > 0);
}
