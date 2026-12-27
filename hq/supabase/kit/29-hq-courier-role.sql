-- =====================================================================
-- cap'S,hit HQ: 29 COURIER ROLE  (run after 24 and 28; safe any time)
--
-- A third role next to Admin and Staff: Courier. A courier sees only
-- "My runs" in HQ (their own deliveries: call, maps, out for delivery,
-- delivered, failed). They can't use the Cashier: the database refuses a
-- sale from a courier unless it's the one booked automatically when they
-- mark a run delivered. Link the courier's login in Settings → Delivery.
--
-- Changes no data and no numbers. Safe to re-run.
-- =====================================================================

do $$ begin
  if to_regclass('public.deliveries') is null then raise exception 'Run 24-hq-delivery.sql first. Nothing changed.'; end if;
end $$;

-- 1) the role
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'staff', 'courier'));

-- 2) admins can give it (Members page). Same function as in 10, plus 'courier'.
create or replace function public.hq_set_member(
  p_id uuid, p_display_name text, p_role text, p_titles text[], p_is_partner boolean, p_active boolean
) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if coalesce(p_role, '') not in ('admin', 'staff', 'courier') or char_length(btrim(coalesce(p_display_name, ''))) not between 1 and 60 then
    return json_build_object('status', 'invalid');
  end if;
  update profiles set display_name = btrim(p_display_name), role = p_role,
         titles = coalesce(p_titles, '{}'), is_partner = coalesce(p_is_partner, false),
         active = coalesce(p_active, true)
   where id = p_id;
  if not found then return json_build_object('status', 'not_found'); end if;
  return json_build_object('status', 'ok');
exception when raise_exception then
  if sqlerrm like 'last_admin%' then return json_build_object('status', 'last_admin'); end if;
  raise;
end $$;

-- 3) couriers don't sell at the stand: only the delivery's own sale goes through
create or replace function public.hq_courier_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if hq_role() = 'courier' and coalesce(current_setting('hq.delivery_sell', true), '') = '' then
    raise exception 'couriers_cannot_sell: couriers only mark deliveries as delivered' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists hq_courier_guard on public.orders;
create trigger hq_courier_guard before insert on public.orders for each row execute function public.hq_courier_guard();

-- 4) address / contact edits on a delivery: admins only (28 let couriers add a landmark; not anymore)
create or replace function public.hq_delivery_update(p_id bigint, p_patch jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare v deliveries%rowtype; v_phone text; v_maps text; v_zone int;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  select * into v from deliveries where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v.status not in ('confirmed', 'processing', 'out_for_delivery', 'failed') then return json_build_object('status', 'locked', 'state', v.status); end if;
  if p_patch ? 'name' then
    if char_length(btrim(coalesce(p_patch->>'name', ''))) not between 2 and 80 then return json_build_object('status', 'invalid', 'field', 'name'); end if;
    v.customer_name := btrim(p_patch->>'name');
  end if;
  if p_patch ? 'phone' then
    v_phone := shop_norm_phone(p_patch->>'phone');
    if char_length(coalesce(v_phone, '')) not between 10 and 15 then return json_build_object('status', 'invalid', 'field', 'phone'); end if;
    v.phone := v_phone;
  end if;
  if p_patch ? 'zone_id' then
    v_zone := nullif(p_patch->>'zone_id', '')::int;
    if v_zone is not null and not exists (select 1 from delivery_zones where id = v_zone) then return json_build_object('status', 'invalid', 'field', 'zone'); end if;
    v.zone_id := v_zone;
  end if;
  if p_patch ? 'address' then v.address := nullif(left(btrim(coalesce(p_patch->>'address', '')), 300), ''); end if;
  if p_patch ? 'landmark' then v.landmark := nullif(left(btrim(coalesce(p_patch->>'landmark', '')), 150), ''); end if;
  if p_patch ? 'maps_url' then
    v_maps := nullif(btrim(coalesce(p_patch->>'maps_url', '')), '');
    if v_maps is not null and v_maps !~* '^https://' then return json_build_object('status', 'invalid', 'field', 'maps_url'); end if;
    v.maps_url := left(v_maps, 500);
  end if;
  if p_patch ? 'preferred_slot' then v.preferred_slot := nullif(left(btrim(coalesce(p_patch->>'preferred_slot', '')), 60), ''); end if;
  if p_patch ? 'note' then v.note := nullif(left(btrim(coalesce(p_patch->>'note', '')), 500), ''); end if;
  update deliveries set customer_name = v.customer_name, phone = v.phone, zone_id = v.zone_id, address = v.address, landmark = v.landmark,
         maps_url = v.maps_url, preferred_slot = v.preferred_slot, note = v.note
   where id = p_id;
  if v.preorder_id is not null then
    update preorders set name = v.customer_name, phone = v.phone, zone_id = v.zone_id, address = v.address, landmark = v.landmark,
           maps_url = v.maps_url, preferred_slot = v.preferred_slot
     where id = v.preorder_id;
  end if;
  perform hq_delivery_log(p_id, 'edited', 'details updated');
  return json_build_object('status', 'ok');
exception when check_violation then return json_build_object('status', 'invalid');
end $$;

revoke all on function public.hq_delivery_update(bigint, jsonb), public.hq_courier_guard() from public, anon;
grant execute on function public.hq_delivery_update(bigint, jsonb) to authenticated;
notify pgrst, 'reload schema';

select 'courier role ready' as status,
       (select count(*) from public.profiles where role = 'courier') as couriers_so_far;
