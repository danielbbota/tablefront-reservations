-- =============================================================================
-- Editable menu for the restaurant product.
--
-- The owner keeps the menu in the dashboard (sections, dishes, a photo per
-- dish); the restaurant's website reads it from /api/public/menu or shows it
-- with widget-menu.js. Structured content the site renders, the way Shopify
-- metaobjects feed a theme.
--
-- Texts are written in the business's own language (name / description) with
-- optional translations in `translations`:
--   { "en": { "name": "...", "description": "..." }, "de": { ... } }
--
-- Photos live in Supabase Storage (public bucket "menu", created by the app
-- on the first upload); only the object path is stored here.
--
-- Apply to STAGING first (tablefront-reservations-staging), then production.
-- =============================================================================

create table if not exists public.menu_sections (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  description text check (description is null or length(description) <= 300),
  translations jsonb not null default '{}'::jsonb check (jsonb_typeof(translations) = 'object'),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id)
);

create index if not exists menu_sections_restaurant_idx
  on public.menu_sections (restaurant_id, sort);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  section_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text check (description is null or length(description) <= 500),
  translations jsonb not null default '{}'::jsonb check (jsonb_typeof(translations) = 'object'),
  -- NULL = no price shown (market price, "ask us").
  price_cents int check (price_cents is null or price_cents between 0 and 10000000),
  -- Object path inside the "menu" bucket: <restaurant_id>/<file>.
  photo_path text check (photo_path is null or length(photo_path) <= 300),
  -- vegetarian, vegan, spicy … (the app validates the values)
  tags text[] not null default '{}',
  -- The 14 allergens of EU Regulation 1169/2011 (the app validates the values).
  allergens text[] not null default '{}',
  -- false = sold out / off the menu for now: hidden on the website.
  available boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  -- A dish can only sit in a section of the same business.
  foreign key (section_id, restaurant_id)
    references public.menu_sections (id, restaurant_id) on delete cascade
);

create index if not exists menu_items_section_idx
  on public.menu_items (restaurant_id, section_id, sort);

-- RLS: same tenant isolation as everything else. The public menu API reads
-- with the service-role key; anon has no access.
alter table public.menu_sections enable row level security;
alter table public.menu_items enable row level security;

drop policy if exists "owners manage own menu sections" on public.menu_sections;
create policy "owners manage own menu sections"
  on public.menu_sections for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

drop policy if exists "owners manage own menu items" on public.menu_items;
create policy "owners manage own menu items"
  on public.menu_items for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());
