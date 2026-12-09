'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createServerSupabase } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { asLang, getT } from '@/lib/i18n';
import { parseMoney } from '@/lib/money';
import {
  MENU_ALLERGENS,
  MENU_BUCKET,
  MENU_LANGS,
  MENU_TAGS,
  cleanTranslations,
  isOwnPhotoPath,
  onlyKnown,
  type MenuItem,
  type MenuSection,
  type MenuText,
} from '@/lib/menu';
import { businessTypeOf, type Lang, type Restaurant } from '@/lib/types';

/**
 * Dashboard actions for the editable menu. Everything runs through the
 * owner's cookie client, so RLS scopes it to the owner's own restaurant.
 * Only removing a replaced photo from storage uses the service-role client,
 * and only for a path inside the restaurant's own folder.
 *
 * Form-bound actions return void; feedback flows via redirect query params.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(message: string, query = ''): never {
  redirect(`/menu?${query ? `${query}&` : ''}error=${encodeURIComponent(message)}`);
}

async function context() {
  const supabase = await createServerSupabase();
  const { data: business } = await supabase.from('restaurants').select('*').single<Restaurant>();
  if (!business) redirect('/login');
  if (businessTypeOf(business) !== 'restaurant') redirect('/');
  const lang = asLang(business.language);
  return { supabase, business, lang, t: getT(lang) };
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? '').trim();

function translationsFrom(formData: FormData, baseLang: Lang, limits: { name: number; description: number }) {
  const input: Partial<Record<Lang, MenuText>> = {};
  for (const lang of MENU_LANGS) {
    input[lang] = { name: text(formData, `name_${lang}`), description: text(formData, `description_${lang}`) };
  }
  return cleanTranslations(input, baseLang, limits);
}

/** Best effort: a photo nobody points at any more is removed from storage. */
async function removePhoto(path: string | null | undefined, restaurantId: string) {
  if (!path || !isOwnPhotoPath(path, restaurantId)) return;
  try {
    await createAdminClient().storage.from(MENU_BUCKET).remove([path]);
  } catch {
    // An orphan file is harmless; never fail the owner's action over it.
  }
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

export async function saveMenuSection(formData: FormData) {
  const { supabase, business, lang, t } = await context();
  const id = text(formData, 'id');
  const back = id ? `section=${id}` : 'section=new';

  const name = text(formData, 'name');
  if (!name || name.length > 80) fail(t('menu.err.name'), back);

  const row = {
    name,
    description: text(formData, 'description').slice(0, 300) || null,
    translations: translationsFrom(formData, lang, { name: 80, description: 300 }),
    active: formData.get('active') === 'on',
  };

  if (id) {
    if (!UUID_RE.test(id)) fail(t('menu.err.save'));
    const { error } = await supabase.from('menu_sections').update(row).eq('id', id);
    if (error) fail(t('menu.err.save'), back);
  } else {
    const { data: last } = await supabase
      .from('menu_sections')
      .select('sort')
      .order('sort', { ascending: false })
      .limit(1)
      .returns<{ sort: number }[]>();
    const { error } = await supabase
      .from('menu_sections')
      .insert({ ...row, restaurant_id: business.id, sort: (last?.[0]?.sort ?? -1) + 1 });
    if (error) fail(t('menu.err.save'), back);
  }

  revalidatePath('/menu');
  redirect('/menu?saved=1');
}

export async function deleteMenuSection(sectionId: string) {
  const { supabase, t } = await context();
  if (!UUID_RE.test(sectionId)) fail(t('menu.err.save'));

  // Deleting a section would silently take its dishes (and photos) with it.
  const { count } = await supabase
    .from('menu_items')
    .select('id', { count: 'exact', head: true })
    .eq('section_id', sectionId);
  if ((count ?? 0) > 0) fail(t('menu.err.sectionNotEmpty'), `section=${sectionId}`);

  const { error } = await supabase.from('menu_sections').delete().eq('id', sectionId);
  if (error) fail(t('menu.err.save'), `section=${sectionId}`);

  revalidatePath('/menu');
  redirect('/menu?deleted=1');
}

// ---------------------------------------------------------------------------
// Dishes
// ---------------------------------------------------------------------------

export async function saveMenuItem(formData: FormData) {
  const { supabase, business, lang, t } = await context();
  const id = text(formData, 'id');
  const sectionId = text(formData, 'sectionId');
  const back = id ? `item=${id}` : `item=new${UUID_RE.test(sectionId) ? `&in=${sectionId}` : ''}`;

  const name = text(formData, 'name');
  if (!name || name.length > 120) fail(t('menu.err.name'), back);
  if (!UUID_RE.test(sectionId)) fail(t('menu.err.section'), back);

  const rawPrice = text(formData, 'price');
  const price = rawPrice === '' ? null : parseMoney(rawPrice);
  if (rawPrice !== '' && price === null) fail(t('menu.err.price'), back);

  const photoPath = text(formData, 'photoPath') || null;
  if (photoPath && !isOwnPhotoPath(photoPath, business.id)) fail(t('menu.err.photo'), back);

  // Read under RLS: proves the section is the owner's.
  const { data: section } = await supabase
    .from('menu_sections')
    .select('id')
    .eq('id', sectionId)
    .maybeSingle<{ id: string }>();
  if (!section) fail(t('menu.err.section'), back);

  const row = {
    section_id: section.id,
    name,
    description: text(formData, 'description').slice(0, 500) || null,
    translations: translationsFrom(formData, lang, { name: 120, description: 500 }),
    price_cents: price,
    photo_path: photoPath,
    tags: onlyKnown(formData.getAll('tags').map(String), MENU_TAGS),
    allergens: onlyKnown(formData.getAll('allergens').map(String), MENU_ALLERGENS),
    available: formData.get('available') === 'on',
  };

  if (id) {
    if (!UUID_RE.test(id)) fail(t('menu.err.save'));
    const { data: before } = await supabase
      .from('menu_items')
      .select('*')
      .eq('id', id)
      .maybeSingle<MenuItem>();
    if (!before) fail(t('menu.err.save'));

    // Moved to another section: it goes to the end of that one.
    let sort = before.sort;
    if (before.section_id !== section.id) sort = await nextItemSort(supabase, section.id);

    const { error } = await supabase.from('menu_items').update({ ...row, sort }).eq('id', id);
    if (error) fail(t('menu.err.save'), back);
    if (before.photo_path && before.photo_path !== photoPath) await removePhoto(before.photo_path, business.id);
  } else {
    const { error } = await supabase
      .from('menu_items')
      .insert({ ...row, restaurant_id: business.id, sort: await nextItemSort(supabase, section.id) });
    if (error) fail(t('menu.err.save'), back);
  }

  revalidatePath('/menu');
  redirect('/menu?saved=1');
}

async function nextItemSort(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  sectionId: string
): Promise<number> {
  const { data } = await supabase
    .from('menu_items')
    .select('sort')
    .eq('section_id', sectionId)
    .order('sort', { ascending: false })
    .limit(1)
    .returns<{ sort: number }[]>();
  return (data?.[0]?.sort ?? -1) + 1;
}

export async function deleteMenuItem(itemId: string) {
  const { supabase, business, t } = await context();
  if (!UUID_RE.test(itemId)) fail(t('menu.err.save'));

  const { data: item } = await supabase.from('menu_items').select('*').eq('id', itemId).maybeSingle<MenuItem>();
  if (!item) fail(t('menu.err.save'));

  const { error } = await supabase.from('menu_items').delete().eq('id', itemId);
  if (error) fail(t('menu.err.save'), `item=${itemId}`);
  await removePhoto(item.photo_path, business.id);

  revalidatePath('/menu');
  redirect('/menu?deleted=1');
}

/** "Sold out tonight" in one tap, without opening the dish. */
export async function setMenuItemAvailable(itemId: string, available: boolean) {
  const { supabase, t } = await context();
  if (!UUID_RE.test(itemId)) fail(t('menu.err.save'));
  const { error } = await supabase.from('menu_items').update({ available }).eq('id', itemId);
  if (error) fail(t('menu.err.save'));
  revalidatePath('/menu');
  redirect('/menu');
}

// ---------------------------------------------------------------------------
// Order
// ---------------------------------------------------------------------------

/**
 * Move a row one place up or down among its siblings. The whole list is
 * renumbered 0..n-1 so equal or gappy sort values can never get it stuck.
 */
async function move(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  table: 'menu_sections' | 'menu_items',
  siblings: { id: string }[],
  id: string,
  direction: 'up' | 'down'
) {
  const from = siblings.findIndex((s) => s.id === id);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= siblings.length) return;
  const order = siblings.map((s) => s.id);
  [order[from], order[to]] = [order[to], order[from]];
  await Promise.all(order.map((rowId, sort) => supabase.from(table).update({ sort }).eq('id', rowId)));
}

export async function moveMenuSection(sectionId: string, direction: 'up' | 'down') {
  const { supabase } = await context();
  const { data } = await supabase
    .from('menu_sections')
    .select('*')
    .order('sort')
    .order('name')
    .returns<MenuSection[]>();
  await move(supabase, 'menu_sections', data ?? [], sectionId, direction);
  revalidatePath('/menu');
  redirect('/menu');
}

export async function moveMenuItem(itemId: string, direction: 'up' | 'down') {
  const { supabase } = await context();
  const { data: item } = await supabase.from('menu_items').select('*').eq('id', itemId).maybeSingle<MenuItem>();
  if (item) {
    const { data } = await supabase
      .from('menu_items')
      .select('*')
      .eq('section_id', item.section_id)
      .order('sort')
      .order('name')
      .returns<MenuItem[]>();
    await move(supabase, 'menu_items', data ?? [], itemId, direction);
  }
  revalidatePath('/menu');
  redirect('/menu');
}
