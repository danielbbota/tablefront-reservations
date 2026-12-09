// The editable menu against the real STAGING project: the schema of migration
// 0010 under real RLS, the real public menu route and a real photo round trip
// through Supabase Storage (upload by the route, public read, removal).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MENU_BUCKET, isOwnPhotoPath } from '@/lib/menu';
import {
  adminClient,
  anonClient,
  createFixtureOwner,
  createFixtureRestaurant,
  getRequest,
  ownerClient,
  type Fixture,
  type OwnerFixture,
} from './helpers';

// The photo route reads the owner from the dashboard cookie; here the same
// signed-in client is handed over directly.
const createServerSupabase = vi.fn<() => Promise<SupabaseClient>>();
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase }));

const { GET: menu } = await import('@/app/api/public/menu/route');
const { POST: uploadPhoto } = await import('@/app/api/menu/photo/route');

let admin: SupabaseClient;
let fx: Fixture;
let other: Fixture;
let owner: OwnerFixture;
let asOwner: SupabaseClient;
let sectionId = '';
let otherSectionId = '';
const uploaded: string[] = [];

// A valid 1x1 PNG.
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0)
);

beforeAll(async () => {
  admin = adminClient();
  fx = await createFixtureRestaurant({ language: 'pt' } as never);
  other = await createFixtureRestaurant();
  owner = await createFixtureOwner(fx.restaurant.id, fx.run);
  asOwner = await ownerClient(owner);
  createServerSupabase.mockImplementation(async () => asOwner);

  const { data, error } = await admin
    .from('menu_sections')
    .insert({ restaurant_id: other.restaurant.id, name: 'Alheia' })
    .select('id')
    .single<{ id: string }>();
  if (error) throw new Error(error.message);
  otherSectionId = data.id;
});

afterAll(async () => {
  if (uploaded.length) await admin.storage.from(MENU_BUCKET).remove(uploaded);
  await owner?.cleanup?.();
  await fx?.cleanup?.();
  await other?.cleanup?.();
});

describe('menu on staging', () => {
  it('the owner builds a menu under RLS, arrays and translations included', async () => {
    const { data: section, error: sectionError } = await asOwner
      .from('menu_sections')
      .insert({ restaurant_id: fx.restaurant.id, name: 'Entradas', translations: { en: { name: 'Starters' } } })
      .select('id')
      .single<{ id: string }>();
    expect(sectionError).toBeNull();
    sectionId = section!.id;

    const { error } = await asOwner.from('menu_items').insert([
      {
        restaurant_id: fx.restaurant.id,
        section_id: sectionId,
        name: 'Amêijoas',
        price_cents: 1450,
        tags: ['house'],
        allergens: ['molluscs', 'sulphites'],
        translations: { en: { name: 'Clams' } },
        available: true,
        sort: 0,
      },
      // Same keys in every row: PostgREST sends NULL for a key one row lacks.
      {
        restaurant_id: fx.restaurant.id,
        section_id: sectionId,
        name: 'Esgotado',
        price_cents: null,
        tags: [],
        allergens: [],
        translations: {},
        available: false,
        sort: 1,
      },
    ]);
    expect(error).toBeNull();
  });

  it('the owner cannot write into another restaurant, nor use its section', async () => {
    const planted = await asOwner.from('menu_sections').insert({ restaurant_id: other.restaurant.id, name: 'Planted' });
    expect(planted.error).not.toBeNull();
    const crossed = await asOwner
      .from('menu_items')
      .insert({ restaurant_id: fx.restaurant.id, section_id: otherSectionId, name: 'Cruzado' });
    expect(crossed.error).not.toBeNull();
    const { data: seen } = await asOwner.from('menu_sections').select('restaurant_id');
    expect((seen ?? []).every((r) => r.restaurant_id === fx.restaurant.id)).toBe(true);
  });

  it('a visitor reads nothing straight from the tables', async () => {
    const { data } = await anonClient().from('menu_items').select('id');
    expect(data ?? []).toHaveLength(0);
  });

  it('uploads a photo to storage, serves it publicly and shows it on the public menu', async () => {
    const body = new FormData();
    body.append('file', new Blob([PNG]), 'photo');
    const res = await uploadPhoto(new NextRequest('http://localhost:3100/api/menu/photo', { method: 'POST', body }));
    const json = await res.json();
    expect(res.status, JSON.stringify(json)).toBe(200);
    uploaded.push(json.path);
    expect(isOwnPhotoPath(json.path, fx.restaurant.id)).toBe(true);

    const served = await fetch(json.url);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG);

    const { error } = await asOwner.from('menu_items').update({ photo_path: json.path }).eq('name', 'Amêijoas');
    expect(error).toBeNull();

    const pub = await menu(getRequest('/api/public/menu', { restaurant: fx.restaurant.slug, lang: 'en' }));
    const out = await pub.json();
    expect(pub.status, JSON.stringify(out)).toBe(200);
    expect(out.sections).toHaveLength(1);
    expect(out.sections[0].name).toBe('Starters');
    expect(out.sections[0].items).toHaveLength(1);
    expect(out.sections[0].items[0]).toMatchObject({
      name: 'Clams',
      priceCents: 1450,
      photo: json.url,
      tags: ['house'],
      // Always in the order of the regulation, whatever order was saved.
      allergens: ['sulphites', 'molluscs'],
    });
  });

  it('the other restaurant’s public menu never shows these dishes', async () => {
    const pub = await menu(getRequest('/api/public/menu', { restaurant: other.restaurant.id }));
    expect((await pub.json()).sections).toEqual([]);
  });
});
