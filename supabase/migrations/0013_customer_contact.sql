-- =============================================================================
-- Customers: phone and email can be changed on the customer record.
--
--   * update_customer_contact(): changes the customer's contact and carries it
--     to their upcoming reservations, so confirmations and reminders reach the
--     new email. Past reservations keep the contact they were made with and
--     stay with the customer.
--   * reservation_customer() no longer re-links a reservation whose contact did
--     not change. Before, saving a past reservation (its form re-sends the old
--     email) would have moved it to a new customer once the customer's own
--     contact had changed.
--
-- Depends on 0012. Safe to run on a live database. STAGING first.
-- =============================================================================

create or replace function public.reservation_customer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.customers;
begin
  if tg_op = 'UPDATE'
     and public.customer_email_key(new.guest_email) = public.customer_email_key(old.guest_email)
     and public.customer_phone_key(new.guest_phone) = public.customer_phone_key(old.guest_phone) then
    return new;
  end if;

  if tg_op = 'INSERT' and new.source = 'widget' and exists (
    select 1 from public.customers c
    where c.restaurant_id = new.restaurant_id
      and c.block_level = 'blocked'
      and ((c.email_key <> '' and c.email_key = public.customer_email_key(new.guest_email))
        or (c.phone_key <> '' and c.phone_key = public.customer_phone_key(new.guest_phone)))
  ) then
    raise exception 'CUSTOMER_BLOCKED' using errcode = 'P0001';
  end if;

  v_customer := public.customer_for(new.restaurant_id, new.guest_name, new.guest_email, new.guest_phone);
  new.customer_id := v_customer.id;
  return new;
end;
$$;

revoke execute on function public.reservation_customer() from public, anon, authenticated;

-- Runs as the caller: RLS limits it to the owner's own business.
create or replace function public.update_customer_contact(
  p_customer_id uuid,
  p_email text,
  p_phone text
)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_restaurant uuid;
begin
  select restaurant_id into v_restaurant from public.customers where id = p_customer_id;
  if not found then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if (v_email <> '' and public.customer_email_key(v_email) = '')
     or (v_phone <> '' and public.customer_phone_key(v_phone) = '') then
    raise exception 'CUSTOMER_CONTACT_INVALID' using errcode = 'P0001';
  end if;
  if v_email = '' and v_phone = '' then
    raise exception 'CUSTOMER_CONTACT_REQUIRED' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.customers o
    where o.restaurant_id = v_restaurant and o.id <> p_customer_id
      and ((v_email <> '' and o.email_key = public.customer_email_key(v_email))
        or (v_phone <> '' and o.phone_key = public.customer_phone_key(v_phone)))
  ) then
    raise exception 'CUSTOMER_CONTACT_TAKEN' using errcode = 'P0001';
  end if;

  update public.customers set email = v_email, phone = v_phone where id = p_customer_id;

  -- Upcoming reservations follow the customer. The trigger finds the same
  -- customer again through the contact that was just saved.
  update public.bookings set guest_email = v_email, guest_phone = v_phone
    where customer_id = p_customer_id and status <> 'cancelled' and date >= current_date;
  update public.appointments set guest_email = v_email, guest_phone = v_phone
    where customer_id = p_customer_id and status <> 'cancelled' and date >= current_date;
  update public.stay_reservations set guest_email = v_email, guest_phone = v_phone
    where customer_id = p_customer_id and status <> 'cancelled' and check_out >= current_date;
end;
$$;

revoke execute on function public.update_customer_contact(uuid, text, text) from public, anon;
grant execute on function public.update_customer_contact(uuid, text, text) to authenticated, service_role;
