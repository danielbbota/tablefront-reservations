// The editable menu: pure rules (translations, photo paths, what the website
// gets), the public API route and the photo upload route.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  buildPublicMenu,
  cleanTranslations,
  isOwnPhotoPath,
  localized,
  menuPhotoUrl,
  type MenuItem,
  type MenuSection,
} from '@/lib/menu';

const createAdminClient = vi.fn<() => unknown>();
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient }));
const createServerSupabase = vi.fn<() => Promise<unknown>>();
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase }));

const { GET: menu, OPTIONS: menuOptions } = await import('@/app/api/public/menu/route');
const { POST: uploadPhoto } = await import('@/app/api/menu/photo/route');

const R = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const S1 = '00000000-0000-4000-8000-0000000000a1';
const S2 = '00000000-0000-4000-8000-0000000000a2';
const S3 = '00000000-0000-4000-8000-0000000000a3';
const FILE = '11111111-1111-4111-8111-111111111111';

const section = (over: Partial<MenuSection>): MenuSection => ({
  id: S1,
  restaurant_id: R,
  name: 'Entradas',
  description: null,
  translations: {},
  active: true,
  sort: 0,
  ...over,
});
const item = (over: Partial<MenuItem>): MenuItem => ({
  id: crypto.randomUUID(),
  restaurant_id: R,
  section_id: S1,
  name: 'Prato',
  description: null,
  translations: {},
  price_cents: 1000,
  photo_path: null,
  tags: [],
  allergens: [],
  available: true,
  sort: 0,
  ...over,
});

describe('menu texts', () => {
  const row = {
    name: 'Polvo à lagareiro',
    description: 'Com batata a murro.',
    translations: { en: { name: 'Octopus lagareiro' }, de: { name: '  ', description: 'Mit Kartoffeln.' } },
  };

  it('uses the translation when there is one, field by field', () => {
    expect(localized(row, 'en', 'pt')).toEqual({ name: 'Octopus lagareiro', description: 'Com batata a murro.' });
    expect(localized(row, 'de', 'pt')).toEqual({ name: 'Polvo à lagareiro', description: 'Mit Kartoffeln.' });
  });

  it('falls back to the restaurant language when nothing is translated', () => {
    expect(localized(row, 'fr', 'pt')).toEqual({ name: 'Polvo à lagareiro', description: 'Com batata a murro.' });
  });

  it('never applies a translation stored for the base language itself', () => {
    expect(localized({ ...row, translations: { pt: { name: 'Outro' } } }, 'pt', 'pt').name).toBe('Polvo à lagareiro');
  });

  it('keeps only filled translations in other languages, within the limits', () => {
    expect(
      cleanTranslations(
        {
          pt: { name: 'ignored: base language' },
          en: { name: '  Octopus  ', description: '' },
          de: { name: '', description: '' },
          fr: { name: 'x'.repeat(200), description: 'Avec pommes de terre.' },
        },
        'pt',
        { name: 120, description: 500 }
      )
    ).toEqual({
      en: { name: 'Octopus' },
      fr: { name: 'x'.repeat(120), description: 'Avec pommes de terre.' },
    });
  });
});

describe('menu photos', () => {
  it('accepts only a file in the restaurant’s own folder', () => {
    expect(isOwnPhotoPath(`${R}/${FILE}.webp`, R)).toBe(true);
    expect(isOwnPhotoPath(`${R}/${FILE}.jpg`, R)).toBe(true);
    expect(isOwnPhotoPath(`${OTHER}/${FILE}.webp`, R)).toBe(false);
    expect(isOwnPhotoPath(`${R}/../${OTHER}/${FILE}.webp`, R)).toBe(false);
    expect(isOwnPhotoPath(`${R}/${FILE}.svg`, R)).toBe(false);
    expect(isOwnPhotoPath(`https://evil.example/${R}/${FILE}.webp`, R)).toBe(false);
  });

  it('builds the public URL, or none without a photo', () => {
    expect(menuPhotoUrl('https://x.supabase.co/', `${R}/${FILE}.webp`)).toBe(
      `https://x.supabase.co/storage/v1/object/public/menu/${R}/${FILE}.webp`
    );
    expect(menuPhotoUrl('https://x.supabase.co', null)).toBeNull();
  });
});

describe('what the website gets', () => {
  const opts = {
    lang: 'en' as const,
    baseLang: 'pt' as const,
    supabaseUrl: 'https://x.supabase.co',
    formatPrice: (cents: number) => `€${(cents / 100).toFixed(2)}`,
  };

  it('orders sections and dishes, hides what is off, drops empty sections', () => {
    const out = buildPublicMenu(
      [
        section({ id: S2, name: 'Peixe', sort: 1, translations: { en: { name: 'Fish' } } }),
        section({ id: S1, name: 'Entradas', sort: 0 }),
        section({ id: S3, name: 'Natal', sort: 2, active: false }),
      ],
      [
        item({ section_id: S1, name: 'B', sort: 1 }),
        item({ section_id: S1, name: 'A', sort: 0, price_cents: null }),
        item({ section_id: S1, name: 'Esgotado', sort: 2, available: false }),
        item({ section_id: S2, name: 'Só esgotado', available: false }),
        item({ section_id: S3, name: 'Peru' }),
      ],
      opts
    );
    expect(out.map((s) => s.name)).toEqual(['Entradas']);
    expect(out[0].items.map((i) => [i.name, i.price])).toEqual([
      ['A', null],
      ['B', '€10.00'],
    ]);
  });

  it('gives each dish its photo URL, known labels and allergens only', () => {
    const [only] = buildPublicMenu(
      [section({})],
      [
        item({
          photo_path: `${R}/${FILE}.webp`,
          tags: ['vegan', 'made-up'],
          allergens: ['nuts', 'gluten', 'kryptonite'],
          translations: { en: { name: 'Dish', description: 'Good.' } },
        }),
      ],
      opts
    );
    expect(only.items[0]).toMatchObject({
      name: 'Dish',
      description: 'Good.',
      priceCents: 1000,
      photo: `https://x.supabase.co/storage/v1/object/public/menu/${R}/${FILE}.webp`,
      tags: ['vegan'],
      allergens: ['gluten', 'nuts'],
    });
  });
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

/** Just enough of the query builder for the two routes. */
function fakeDb(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const q: Record<string, unknown> = {};
      Object.assign(q, {
        select: () => q,
        returns: () => q,
        eq: (column: string, value: unknown) => {
          rows = rows.filter((r) => r[column] === value);
          return q;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (resolve: (v: unknown) => unknown) => resolve({ data: rows, error: null }),
      });
      return q;
    },
  };
}

const get = (query: string) => new NextRequest(new URL(`/api/public/menu${query}`, 'http://localhost:3100'));

describe('GET /api/public/menu', () => {
  const tables = {
    restaurants: [
      { id: R, name: 'Girassol', slug: 'girassol', language: 'pt', currency: 'EUR', business_type: 'restaurant' },
      { id: OTHER, name: 'Studio', slug: 'studio', language: 'pt', business_type: 'classes' },
    ],
    menu_sections: [section({ translations: { en: { name: 'Starters' } } }), section({ id: S2, restaurant_id: OTHER, name: 'Alheio' })],
    menu_items: [
      item({ name: 'Amêijoas', price_cents: 1450, allergens: ['molluscs'], tags: ['house'] }),
      item({ restaurant_id: OTHER, section_id: S2, name: 'De outro' }),
    ],
  };

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    createAdminClient.mockReset();
    createAdminClient.mockImplementation(() => fakeDb(tables));
  });

  it('rejects a missing or malformed restaurant before touching the database', async () => {
    createAdminClient.mockImplementation(() => {
      throw new Error('database must not be touched');
    });
    expect((await menu(get(''))).status).toBe(400);
    expect((await menu(get('?restaurant=Not%20A%20Slug!'))).status).toBe(404);
  });

  it('answers 404 for an unknown restaurant and for a business that is not a restaurant', async () => {
    expect((await menu(get('?restaurant=nobody'))).status).toBe(404);
    expect((await menu(get(`?restaurant=${OTHER}`))).status).toBe(404);
  });

  it('returns the menu by id or slug, in the restaurant language, for any origin', async () => {
    for (const key of [R, 'girassol']) {
      const res = await menu(get(`?restaurant=${key}`));
      expect(res.status).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(res.headers.get('Cache-Control')).toContain('max-age=0');
      expect(res.headers.get('CDN-Cache-Control')).toContain('s-maxage=60');
      const body = await res.json();
      expect(body.language).toBe('pt');
      expect(body.sections).toHaveLength(1);
      expect(body.sections[0].name).toBe('Entradas');
      expect(body.sections[0].items).toHaveLength(1);
      expect(body.sections[0].items[0]).toMatchObject({ name: 'Amêijoas', priceCents: 1450 });
      expect(body.sections[0].items[0].price).toMatch(/14,50/);
      expect(body.labels.allergens.molluscs).toBe('Moluscos');
      expect(body.labels.tags.house).toBe('Especialidade da casa');
    }
  });

  it('translates on request and ignores a language it does not know', async () => {
    const en = await (await menu(get(`?restaurant=${R}&lang=en`))).json();
    expect(en.language).toBe('en');
    expect(en.sections[0].name).toBe('Starters');
    expect(en.sections[0].items[0].name).toBe('Amêijoas');
    expect(en.labels.allergensTitle).toBe('Allergens');
    const odd = await (await menu(get(`?restaurant=${R}&lang=xx`))).json();
    expect(odd.language).toBe('pt');
  });

  it('answers the CORS preflight', async () => {
    expect((await menuOptions()).status).toBe(204);
  });
});

describe('POST /api/menu/photo', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
  const uploads: { bucket: string; path: string; type: string }[] = [];
  let bucketExists = true;

  const post = (file: Blob | null) => {
    const body = new FormData();
    if (file) body.append('file', file, 'whatever.exe');
    return new NextRequest(new URL('/api/menu/photo', 'http://localhost:3100'), { method: 'POST', body });
  };
  const signedInAs = (business: Row | null) =>
    createServerSupabase.mockImplementation(async () => fakeDb({ restaurants: business ? [business] : [] }));

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    uploads.length = 0;
    bucketExists = true;
    createAdminClient.mockReset();
    createAdminClient.mockImplementation(() => ({
      storage: {
        createBucket: async () => {
          bucketExists = true;
          return { error: null };
        },
        from: (bucket: string) => ({
          upload: async (path: string, _bytes: Uint8Array, options: { contentType: string }) => {
            if (!bucketExists) return { error: { message: 'Bucket not found' } };
            uploads.push({ bucket, path, type: options.contentType });
            return { error: null };
          },
        }),
      },
    }));
  });

  it('refuses anyone who is not a signed-in restaurant owner', async () => {
    signedInAs(null);
    expect((await uploadPhoto(post(new Blob([PNG])))).status).toBe(401);
    signedInAs({ id: OTHER, business_type: 'stays' });
    expect((await uploadPhoto(post(new Blob([PNG])))).status).toBe(401);
    expect(uploads).toHaveLength(0);
  });

  it('refuses a missing file and a file that is not an image, whatever it is called', async () => {
    signedInAs({ id: R, business_type: 'restaurant' });
    expect((await uploadPhoto(post(null))).status).toBe(400);
    expect((await uploadPhoto(post(new Blob(['<svg onload=alert(1)>'], { type: 'image/png' })))).status).toBe(415);
    expect(uploads).toHaveLength(0);
  });

  it('stores the photo in the restaurant’s own folder and returns path and URL', async () => {
    signedInAs({ id: R, business_type: 'restaurant' });
    const res = await uploadPhoto(post(new Blob([PNG], { type: 'application/octet-stream' })));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(isOwnPhotoPath(body.path, R)).toBe(true);
    expect(body.path.endsWith('.png')).toBe(true);
    expect(body.url).toBe(`https://x.supabase.co/storage/v1/object/public/menu/${body.path}`);
    expect(uploads).toEqual([{ bucket: 'menu', path: body.path, type: 'image/png' }]);
  });

  it('creates the bucket on the very first upload', async () => {
    signedInAs({ id: R, business_type: 'restaurant' });
    bucketExists = false;
    expect((await uploadPhoto(post(new Blob([PNG])))).status).toBe(200);
    expect(uploads).toHaveLength(1);
  });
});
