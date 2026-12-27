-- =====================================================================
-- cap'S,hit HQ: 33 SOLD OUT + FREE DELIVERY WITH A PROMO CODE  (run after 24; safe any time)
--
-- The website can't take an order for more caps than are free (15 in stock =
-- at most 15 can be ordered, across all customers, even at the same moment).
-- Free = left in stock − reserved for confirmed deliveries − caps in
-- website orders still waiting for you (New / Contacted / Confirmed without
-- a delivery yet). Coming-soon caps (the Xmas reserve) are not limited.
-- The website shows "Sold out" when a cap has none free.
--
-- A website order with a promo code (HIT-) gets free delivery: 0 EGP
-- instead of the delivery fee. Orders already placed keep their fee.
-- Changes no data and no numbers.
-- =====================================================================

do $$ begin
  if to_regclass('public.deliveries') is null then raise exception 'Run 24-hq-delivery.sql first. Nothing changed.'; end if;
end $$;

-- caps in website orders that are waiting (not on a delivery yet)
create or replace function public.shop_on_hold(p_item int, p_except bigint default null) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(l.qty), 0)::int
    from preorder_lines l join preorders p on p.id = l.preorder_id
   where l.item_id = p_item and p.status in ('new', 'contacted', 'confirmed')
     and (p_except is null or p.id <> p_except)
     and not exists (select 1 from deliveries d where d.preorder_id = p.id and d.status <> 'cancelled');
$$;

-- what the website may still sell
create or replace function public.shop_free(p_item int) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, hq_stock_left(p_item) - hq_stock_reserved(p_item) - shop_on_hold(p_item));
$$;

-- for the website: free caps per live cap
create or replace function public.shop_stock() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('status', 'ok', 'items', coalesce(json_agg(json_build_object('item_id', i.id, 'free', shop_free(i.id))), '[]'::json))
    from inventory_items i where i.archived_at is null and i.shop_status = 'live';
$$;

-- refuse a website order line for more than is free (live caps only)
create or replace function public.shop_sold_out_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_free int; v_name text;
begin
  select name into v_name from inventory_items where id = new.item_id and shop_status = 'live';
  if v_name is null then return new; end if;   -- coming soon: not limited
  -- two orders for the same cap at the same moment wait for each other, so the last cap can't be sold twice
  perform 1 from inventory_items where id = new.item_id for update;
  v_free := greatest(0, hq_stock_left(new.item_id) - hq_stock_reserved(new.item_id) - shop_on_hold(new.item_id, new.preorder_id))
            - coalesce((select sum(qty) from preorder_lines where preorder_id = new.preorder_id and item_id = new.item_id), 0);
  if new.qty > v_free then
    raise exception 'sold_out: % (% left)', v_name, greatest(v_free, 0) using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists shop_sold_out_guard on public.preorder_lines;
create trigger shop_sold_out_guard before insert on public.preorder_lines for each row execute function public.shop_sold_out_guard();

-- free delivery with a promo code
create or replace function public.preorder_submit_v2(
  p_name text, p_phone text, p_instagram text, p_lines jsonb,
  p_promo_code text default null, p_note text default null, p_hp text default null,
  p_fulfillment text default 'pickup', p_zone_id int default null, p_address text default null,
  p_landmark text default null, p_maps_url text default null, p_slot text default null,
  p_pay text default 'cash_on_delivery'
) returns json
language plpgsql security definer set search_path = public as $$
declare r json; v_qty int; v_fee int;
begin
  if coalesce(p_fulfillment, 'pickup') not in ('pickup', 'delivery') then
    return json_build_object('status', 'invalid', 'field', 'fulfillment');
  end if;
  if p_fulfillment = 'delivery' then
    if coalesce(shop_setting('delivery_enabled'), 'true') <> 'true' then
      return json_build_object('status', 'delivery_off');
    end if;
    if not exists (select 1 from delivery_zones where id = p_zone_id and archived_at is null) then
      return json_build_object('status', 'invalid', 'field', 'zone');
    end if;
    if char_length(btrim(coalesce(p_address, ''))) not between 8 and 300 then
      return json_build_object('status', 'invalid', 'field', 'address');
    end if;
    if coalesce(p_pay, '') not in ('cash_on_delivery', 'instapay_on_delivery', 'wallet_on_delivery', 'prepaid_instapay') then
      return json_build_object('status', 'invalid', 'field', 'pay');
    end if;
  end if;
  r := preorder_submit(p_name, p_phone, p_instagram, p_lines, p_promo_code, p_note, p_hp);
  if r->>'status' <> 'ok' or coalesce(p_hp, '') <> '' or p_fulfillment = 'pickup' then return r; end if;

  select sum((l->>'qty')::int) into v_qty from jsonb_array_elements(p_lines) l;
  -- a promo code means free delivery
  v_fee := case when coalesce((r->>'promo_applied')::boolean, false) then 0 else hq_delivery_fee(p_zone_id, v_qty) end;
  update preorders set fulfillment = 'delivery', zone_id = p_zone_id,
         address = left(btrim(p_address), 300), landmark = nullif(left(btrim(coalesce(p_landmark, '')), 150), ''),
         maps_url = case when p_maps_url ~* '^https://' then left(btrim(p_maps_url), 500) end,
         preferred_slot = nullif(left(btrim(coalesce(p_slot, '')), 60), ''), pay_preference = p_pay, delivery_fee = v_fee
   where ref = r->>'ref';
  return (r::jsonb || jsonb_build_object('delivery_fee', v_fee,
                                         'grand_total', coalesce((r->>'total')::numeric, 0) + v_fee))::json;
end $$;

revoke all on function public.shop_on_hold(int, bigint), public.shop_free(int), public.shop_sold_out_guard() from public, anon;
grant execute on function public.shop_stock() to anon, authenticated;
notify pgrst, 'reload schema';

select 'sold out guard on' as status, (select count(*) from inventory_items where archived_at is null and shop_status = 'live' and shop_free(id) = 0) as caps_sold_out_now;
