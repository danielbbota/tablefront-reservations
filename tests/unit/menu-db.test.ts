// Database behaviour of migration 0010 (editable menu), proven against a real
// in-process Postgres with every migration applied (tests/helpers/pglite).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asRole, migratedDatabase, pgError } from '../helpers/pglite';

let db: PGlite;

type Tenant = { id: string; owner: string; section: string };
const A: Tenant = { id: '', owner: '', section: '' };
const B: Tenant = { id: '', owner: '', section: '' };

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

async function seedTenant(target: Tenant, slug: string) {
  target.id = (await one<{ id: string }>(`insert into restaurants (name, slug) values ($1, $1) returning id`, [slug])).id;
  target.owner = (
    await one<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [`${slug}@example.test`])
  ).id;
  await db.query(`insert into owners (id, restaurant_id, email) values ($1, $2, $3)`, [
    target.owner,
    target.id,
    `${slug}@example.test`,
  ]);
  target.section = (
    await one<{ id: string }>(`insert into menu_sections (restaurant_id, name) values ($1, 'Entradas') returning id`, [
      target.id,
    ])
  ).id;
  await db.query(`insert into menu_items (restaurant_id, section_id, name, price_cents) values ($1, $2, 'Sopa', 350)`, [
    target.id,
    target.section,
  ]);
}

beforeAll(async () => {
  db = await migratedDatabase();
  await seedTenant(A, 'menu-a');
  await seedTenant(B, 'menu-b');
  // Starting the in-process database runs every migration: slow when the whole suite runs at once.
}, 60_000);

describe('migration 0010: menu', () => {
  it('a new dish is available, without photo, labels or translations', async () => {
    const row = await one<Record<string, unknown>>(
      `select available, photo_path, tags, allergens, translations, sort from menu_items where restaurant_id = $1`,
      [A.id]
    );
    expect(row).toEqual({ available: true, photo_path: null, tags: [], allergens: [], translations: {}, sort: 0 });
  });

  it('a dish may have no price, but never a negative one or an empty name', async () => {
    await db.query(`insert into menu_items (restaurant_id, section_id, name) values ($1, $2, 'Peixe do dia')`, [
      A.id,
      A.section,
    ]);
    const negative = await pgError(() =>
      db.query(`insert into menu_items (restaurant_id, section_id, name, price_cents) values ($1, $2, 'X', -1)`, [
        A.id,
        A.section,
      ])
    );
    expect(negative.code).toBe('23514');
    const blank = await pgError(() =>
      db.query(`insert into menu_items (restaurant_id, section_id, name) values ($1, $2, '   ')`, [A.id, A.section])
    );
    expect(blank.code).toBe('23514');
  });

  it('a dish cannot sit in another restaurant’s section', async () => {
    const err = await pgError(() =>
      db.query(`insert into menu_items (restaurant_id, section_id, name) values ($1, $2, 'Intruso')`, [A.id, B.section])
    );
    expect(err.code).toBe('23503');
  });

  it('an owner sees and changes only their own menu', async () => {
    await asRole(db, 'authenticated', A.owner, async () => {
      const sections = (await db.query<{ restaurant_id: string }>(`select restaurant_id from menu_sections`)).rows;
      const items = (await db.query<{ restaurant_id: string }>(`select restaurant_id from menu_items`)).rows;
      expect(sections.length).toBeGreaterThan(0);
      expect(items.length).toBeGreaterThan(0);
      expect([...sections, ...items].every((r) => r.restaurant_id === A.id)).toBe(true);

      const touched = await db.query(`update menu_items set name = 'Hacked' where restaurant_id = $1 returning id`, [B.id]);
      expect(touched.rows).toHaveLength(0);
      const removed = await db.query(`delete from menu_sections where id = $1 returning id`, [B.section]);
      expect(removed.rows).toHaveLength(0);

      const planted = await pgError(() =>
        db.query(`insert into menu_sections (restaurant_id, name) values ($1, 'Planted')`, [B.id])
      );
      expect(planted.code).toBe('42501');
    });
    expect((await one<{ name: string }>(`select name from menu_items where restaurant_id = $1`, [B.id])).name).toBe('Sopa');
  });

  it('a visitor without a login reads nothing: the website goes through the API', async () => {
    await asRole(db, 'anon', null, async () => {
      expect((await db.query(`select id from menu_sections`)).rows).toHaveLength(0);
      expect((await db.query(`select id from menu_items`)).rows).toHaveLength(0);
    });
  });

  it('the menu goes with the restaurant, and dishes with their section', async () => {
    const gone = { id: '', owner: '', section: '' };
    await seedTenant(gone, 'menu-gone');
    await db.query(`delete from menu_sections where id = $1`, [gone.section]);
    expect((await db.query(`select id from menu_items where restaurant_id = $1`, [gone.id])).rows).toHaveLength(0);

    await db.query(`insert into menu_sections (restaurant_id, name) values ($1, 'Outra')`, [gone.id]);
    await db.query(`delete from restaurants where id = $1`, [gone.id]);
    expect((await db.query(`select id from menu_sections where restaurant_id = $1`, [gone.id])).rows).toHaveLength(0);
  });
});
