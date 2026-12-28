-- Online orders for restaurants: pick-up and delivery, from the menu the owner
-- already keeps (migration 0010). The customer pays at the restaurant or at
-- the door; no online payment here.
--
--   restaurants.orders_*   per-restaurant switches and rules
--   orders                 one order: who, pick-up or delivery, when, totals
--   order_items            a copy of each dish as ordered (name and price are
--                          frozen, so editing the menu never rewrites history)
--   create_widget_order()  the only way the public creates an order: prices
--                          come from the database, never from the browser

alter table public.restaurants
  add column if not exists orders_enabled boolean not null default false,
  add column if not exists orders_pickup boolean not null default true,
  add column if not exists orders_delivery boolean not null default false,
  -- Earliest time an order can be asked for: now + this many minutes.
  add column if not exists orders_prep_minutes int not null default 30
    check (orders_prep_minutes between 0 and 240),
  add column if not exists orders_delivery_extra_minutes int not null default 15
    check (orders_delivery_extra_minutes between 0 and 240),
  add column if not exists orders_delivery_fee_cents int not null default 0
    check (orders_delivery_fee_cents between 0 and 1000000),
  -- Smallest dish total accepted for a delivery (0 = none).
  add column if not exists orders_delivery_min_cents int not null default 0
    check (orders_delivery_min_cents between 0 and 10000000),
  -- Where the restaurant delivers, in the owner's words ("Lagos e Luz").
  add column if not exists orders_delivery_area text
    check (orders_delivery_area is null or length(orders_delivery_area) <= 300);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  -- Short number the customer and the kitchen say out loud, per restaurant.
  number int not null,
  type text not null check (type in ('pickup', 'delivery')),
  status text not null default 'new'
    check (status in ('new', 'accepted', 'ready', 'completed', 'cancelled')),
  -- When the customer wants it, in the restaurant's own timezone.
  date date not null,
  time_slot time not null,
  guest_name text not null check (length(btrim(guest_name)) between 1 and 120),
  guest_phone text not null default '' check (length(guest_phone) <= 40),
  guest_email text not null default '' check (length(guest_email) <= 200),
  guest_lang text not null default 'en' check (guest_lang in ('en', 'pt', 'de', 'fr')),
  address text check (address is null or length(address) <= 300),
  notes text check (notes is null or length(notes) <= 1000),
  subtotal_cents int not null check (subtotal_cents >= 0),
  delivery_fee_cents int not null default 0 check (delivery_fee_cents >= 0),
  total_cents int not null check (total_cents >= 0),
  source text not null default 'widget' check (source in ('widget', 'manual')),
  customer_id uuid,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  unique (restaurant_id, number),
  check (type <> 'delivery' or length(btrim(coalesce(address, ''))) > 0),
  constraint orders_customer_fk
    foreign key (customer_id, restaurant_id)
    references public.customers (id, restaurant_id) on delete set null (customer_id)
);

create index if not exists orders_restaurant_day_idx on public.orders (restaurant_id, date, time_slot);
create index if not exists orders_customer_idx on public.orders (customer_id) where customer_id is not null;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  -- The dish it came from; gone from the menu later = NULL, the copy stays.
  menu_item_id uuid references public.menu_items (id) on delete set null,
  name text not null check (length(name) between 1 and 120),
  price_cents int not null check (price_cents >= 0),
  quantity int not null check (quantity between 1 and 99),
  sort int not null default 0,
  foreign key (order_id, restaurant_id)
    references public.orders (id, restaurant_id) on delete cascade
);

create index if not exists order_items_order_idx on public.order_items (order_id, sort);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;

drop policy if exists "owners manage own orders" on public.orders;
create policy "owners manage own orders"
  on public.orders for all
  using (restaurant_id = public.my_restaurant_id())
  with check (restaurant_id = public.my_restaurant_id());

drop policy if exists "owners read own order items" on public.order_items;
create policy "owners read own order items"
  on public.order_items for select
  using (restaurant_id = public.my_restaurant_id());

-- Same customer record as bookings: found by email or phone, blocked
-- customers are refused (CUSTOMER_BLOCKED), as in migration 0012.
drop trigger if exists orders_customer on public.orders;
create trigger orders_customer
  before insert or update of guest_email, guest_phone on public.orders
  for each row execute function public.reservation_customer();

-- ---------------------------------------------------------------------------
-- create_widget_order: p_items is [{"id": "<menu item uuid>", "qty": 2}, …].
-- The caller (the public API, service role) has already checked the time
-- against opening hours; everything about money is decided here.
-- ---------------------------------------------------------------------------
create or replace function public.create_widget_order(
  p_restaurant_id uuid,
  p_type text,
  p_date date,
  p_time_slot time,
  p_guest_name text,
  p_guest_phone text,
  p_guest_email text,
  p_guest_lang text,
  p_address text,
  p_notes text,
  p_items jsonb
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_restaurant public.restaurants;
  v_order public.orders;
  v_subtotal int := 0;
  v_fee int := 0;
  v_number int;
  v_lines int;
  v_found int;
begin
  -- One order at a time per restaurant: numbers never collide.
  select * into v_restaurant from public.restaurants where id = p_restaurant_id for update;
  if not found or v_restaurant.business_type <> 'restaurant' or not v_restaurant.orders_enabled then
    raise exception 'ORDERS_CLOSED' using errcode = 'P0001';
  end if;
  if p_type = 'pickup' and not v_restaurant.orders_pickup
     or p_type = 'delivery' and not v_restaurant.orders_delivery
     or p_type not in ('pickup', 'delivery') then
    raise exception 'ORDER_TYPE_UNAVAILABLE' using errcode = 'P0001';
  end if;
  if p_type = 'delivery' and length(btrim(coalesce(p_address, ''))) = 0 then
    raise exception 'ORDER_ADDRESS_REQUIRED' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 60 then
    raise exception 'ORDER_EMPTY' using errcode = 'P0001';
  end if;

  create temporary table if not exists _order_lines (
    item_id uuid, qty int, pos int
  ) on commit drop;
  truncate _order_lines;
  begin
    insert into _order_lines (item_id, qty, pos)
    select (e.value ->> 'id')::uuid, (e.value ->> 'qty')::int, e.ordinality::int
    from jsonb_array_elements(p_items) with ordinality as e (value, ordinality);
  exception when others then
    raise exception 'ORDER_ITEMS_INVALID' using errcode = 'P0001';
  end;
  if exists (select 1 from _order_lines where qty is null or qty < 1 or qty > 99 or item_id is null)
     or (select count(*) from _order_lines) <> (select count(distinct item_id) from _order_lines) then
    raise exception 'ORDER_ITEMS_INVALID' using errcode = 'P0001';
  end if;

  select count(*) into v_lines from _order_lines;
  -- Only dishes of this restaurant that are on the menu now, with a price,
  -- in a visible section.
  select count(*), coalesce(sum(i.price_cents * l.qty), 0)
    into v_found, v_subtotal
  from _order_lines l
  join public.menu_items i on i.id = l.item_id
  join public.menu_sections s on s.id = i.section_id
  where i.restaurant_id = p_restaurant_id and i.available and s.active and i.price_cents is not null;
  if v_found <> v_lines then
    raise exception 'ORDER_ITEM_UNAVAILABLE' using errcode = 'P0001';
  end if;

  if p_type = 'delivery' then
    if v_subtotal < v_restaurant.orders_delivery_min_cents then
      raise exception 'ORDER_BELOW_MINIMUM' using errcode = 'P0001';
    end if;
    v_fee := v_restaurant.orders_delivery_fee_cents;
  end if;

  select coalesce(max(number), 0) + 1 into v_number from public.orders where restaurant_id = p_restaurant_id;

  insert into public.orders (
    restaurant_id, number, type, date, time_slot, guest_name, guest_phone, guest_email, guest_lang,
    address, notes, subtotal_cents, delivery_fee_cents, total_cents, source
  ) values (
    p_restaurant_id, v_number, p_type, p_date, p_time_slot, btrim(p_guest_name),
    btrim(coalesce(p_guest_phone, '')), lower(btrim(coalesce(p_guest_email, ''))),
    case when p_guest_lang in ('en', 'pt', 'de', 'fr') then p_guest_lang else 'en' end,
    case when p_type = 'delivery' then btrim(p_address) else null end,
    nullif(btrim(coalesce(p_notes, '')), ''), v_subtotal, v_fee, v_subtotal + v_fee, 'widget'
  ) returning * into v_order;

  insert into public.order_items (order_id, restaurant_id, menu_item_id, name, price_cents, quantity, sort)
  select v_order.id, p_restaurant_id, i.id, i.name, i.price_cents, l.qty, l.pos
  from _order_lines l join public.menu_items i on i.id = l.item_id;

  return v_order;
end;
$$;

revoke execute on function public.create_widget_order(uuid, text, date, time, text, text, text, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_widget_order(uuid, text, date, time, text, text, text, text, text, text, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- Erasing a customer (GDPR) also blanks their orders, address included.
-- ---------------------------------------------------------------------------
create or replace function public.erase_customer(p_customer_id uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from public.customers where id = p_customer_id) then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.customer_reservations r
    where r.customer_id = p_customer_id and r.status <> 'cancelled' and coalesce(r.end_date, r.date) >= current_date
  ) or exists (
    select 1 from public.orders o
    where o.customer_id = p_customer_id and o.status in ('new', 'accepted', 'ready')
  ) then
    raise exception 'CUSTOMER_HAS_UPCOMING' using errcode = 'P0001';
  end if;

  update public.bookings set guest_name = '—', guest_email = '', guest_phone = '', notes = null
    where customer_id = p_customer_id;
  update public.appointments set guest_name = '—', guest_email = '', guest_phone = '', notes = null
    where customer_id = p_customer_id;
  update public.stay_reservations set guest_name = '—', guest_email = '', guest_phone = '', notes = null
    where customer_id = p_customer_id;
  update public.orders
    set guest_name = '—', guest_email = '', guest_phone = '', notes = null,
        address = case when type = 'delivery' then '—' else null end
    where customer_id = p_customer_id;
  delete from public.customers where id = p_customer_id;
end;
$$;

revoke execute on function public.erase_customer(uuid) from public, anon;
grant execute on function public.erase_customer(uuid) to authenticated, service_role;
