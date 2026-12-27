-- =====================================================================
-- cap'S,hit HQ: 28 EDIT ORDERS  (run after 24; safe any time)
--
-- Fix an order's details after it came in: name, phone, Instagram, area,
-- address, landmark, maps link, best time, note. If the order already has
-- an open delivery, the courier's card gets the same details.
--   hq_preorder_update   (admins)  · Online orders → ✎ Edit
--   hq_delivery_update   (admins) · Delivery → drawer → ✎ Edit details
-- Only these two functions: changes no data and no numbers. Safe to re-run.
-- =====================================================================

do $$ begin
  if to_regclass('public.deliveries') is null then raise exception 'Run 24-hq-delivery.sql first. Nothing changed.'; end if;
end $$;

-- p_patch keys (all optional; a key that is present is saved, "" clears an optional field):
--   name, phone, instagram, note, fulfillment ('pickup'|'delivery'), zone_id, address, landmark, maps_url, preferred_slot
create or replace function public.hq_preorder_update(p_id bigint, p_patch jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare v preorders%rowtype; v_phone text; v_name text; v_zone int; v_maps text;
        t text := '';   -- helper for trimmed optional text
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  select * into v from preorders where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v.status in ('fulfilled', 'cancelled') then return json_build_object('status', 'locked', 'state', v.status); end if;

  if p_patch ? 'name' then
    v_name := btrim(coalesce(p_patch->>'name', ''));
    if char_length(v_name) not between 2 and 80 then return json_build_object('status', 'invalid', 'field', 'name'); end if;
    v.name := v_name;
  end if;
  if p_patch ? 'phone' then
    v_phone := shop_norm_phone(p_patch->>'phone');
    if char_length(coalesce(v_phone, '')) not between 10 and 15 then return json_build_object('status', 'invalid', 'field', 'phone'); end if;
    v.phone := v_phone;
  end if;
  if p_patch ? 'instagram' then v.instagram := nullif(left(regexp_replace(btrim(coalesce(p_patch->>'instagram', '')), '^@+', ''), 60), ''); end if;
  if p_patch ? 'note' then v.note := nullif(left(btrim(coalesce(p_patch->>'note', '')), 500), ''); end if;
  if p_patch ? 'fulfillment' then
    if p_patch->>'fulfillment' not in ('pickup', 'delivery') then return json_build_object('status', 'invalid', 'field', 'fulfillment'); end if;
    v.fulfillment := p_patch->>'fulfillment';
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

  update preorders set name = v.name, phone = v.phone, instagram = v.instagram, note = v.note, fulfillment = v.fulfillment,
         zone_id = v.zone_id, address = v.address, landmark = v.landmark, maps_url = v.maps_url, preferred_slot = v.preferred_slot,
         handled_by = auth.uid()
   where id = p_id;
  -- the courier's card follows (only while the delivery is still open)
  update deliveries set customer_name = v.name, phone = v.phone, zone_id = coalesce(v.zone_id, zone_id), address = v.address,
         landmark = v.landmark, maps_url = v.maps_url, preferred_slot = v.preferred_slot
   where preorder_id = p_id and status in ('confirmed', 'processing', 'out_for_delivery', 'failed');
  if found then
    perform hq_delivery_log(d.id, 'edited', 'details updated') from deliveries d where d.preorder_id = p_id and d.status in ('confirmed', 'processing', 'out_for_delivery', 'failed');
  end if;
  return json_build_object('status', 'ok');
exception when check_violation then return json_build_object('status', 'invalid');
end $$;

-- Edit a delivery's details from its drawer (admins only).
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
  -- keep the website order in step (what the customer sees when tracking stays the same)
  if v.preorder_id is not null then
    update preorders set name = v.customer_name, phone = v.phone, zone_id = v.zone_id, address = v.address, landmark = v.landmark,
           maps_url = v.maps_url, preferred_slot = v.preferred_slot
     where id = v.preorder_id;
  end if;
  perform hq_delivery_log(p_id, 'edited', 'details updated');
  return json_build_object('status', 'ok');
exception when check_violation then return json_build_object('status', 'invalid');
end $$;

revoke all on function public.hq_preorder_update(bigint, jsonb), public.hq_delivery_update(bigint, jsonb) from public, anon;
grant execute on function public.hq_preorder_update(bigint, jsonb), public.hq_delivery_update(bigint, jsonb) to authenticated;
notify pgrst, 'reload schema';

select 'order editing ready' as status;
