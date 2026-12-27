-- =====================================================================
-- cap'S,hit HQ: 30 REFRESH  (run after 24; safe any time, as often as needed)
--
-- Puts back the newest version of every function the older setup files
-- (20, 21, 22, 23) can overwrite if one of them is run again after the
-- delivery script: the Online orders list (with the delivery details),
-- pickup / cancel rules, delivery settings, money per payment method, the
-- return windows, the courier rules, and every permission.
--
-- Signs it's needed: Online orders has no ✎ Edit / → Delivery buttons, or the
-- website shows the old checkout. Changes no data, no numbers.
-- =====================================================================

do $$ begin
  if to_regclass('public.deliveries') is null then raise exception 'Run 24-hq-delivery.sql first. Nothing changed.'; end if;
end $$;

-- money per payment method, counting courier settlements (24)
create or replace function public.hq_expected_balance(p_method int) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select opening_balance from payment_methods where id = p_method), 0)
    + coalesce((select sum(m.qty * m.price) from inventory_moves m join orders o on o.id = m.order_id
                 where o.pay_method_id = p_method and m.kind = 'sold' and m.voided_at is null and o.voided_at is null), 0)
    + coalesce((select sum(amount) from other_income  where pay_method_id = p_method and voided_at is null), 0)
    + coalesce((select sum(amount) from partner_moves where pay_method_id = p_method and voided_at is null and kind = 'money_in'), 0)
    - coalesce((select sum(amount) from partner_moves where pay_method_id = p_method and voided_at is null and kind <> 'money_in'), 0)
    - coalesce((select sum(amount) from expenses      where pay_method_id = p_method and voided_at is null and paid_by is null), 0)
    + coalesce((select sum(handed) from courier_settlements where to_method_id = p_method and voided_at is null), 0)
    - coalesce((select sum(handed) from courier_settlements where p_method = hq_cod_method() and voided_at is null), 0);
$$;

-- ---------------------------------------------------------------------
-- 9b) Fit with the HQ screens that already exist
-- ---------------------------------------------------------------------
-- Settings → Delivery can save the delivery keys (same function as 23, plus these keys)
create or replace function public.hq_set_setting(p_key text, p_value text) returns json
language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if p_key = 'preorders_open' then
    if v not in ('true', 'false') then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'promo_pct' then
    if v !~ '^\d{1,2}$' or v::int > 90 then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'xmas_drop_date' then
    if v <> '' and (v !~ '^\d{4}-\d{2}-\d{2}$' or to_date(v, 'YYYY-MM-DD')::text <> v) then
      return json_build_object('status', 'invalid');
    end if;
  elsif p_key = 'new_codes_enabled' then
    if v not in ('true', 'false') then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'notify_big_expense_egp' then
    if v !~ '^\d{1,8}$' then return json_build_object('status', 'invalid'); end if;
  -- delivery + returns (24-hq-delivery.sql)
  elsif p_key = 'delivery_enabled' then
    if v not in ('true', 'false') then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'delivery_fee_mode' then
    if v not in ('zone', 'flat', 'free') then return json_build_object('status', 'invalid'); end if;
  elsif p_key in ('delivery_flat_fee', 'delivery_free_over_qty') then
    if v !~ '^\d{1,4}$' or v::int > 5000 then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'delivery_cash_alert_egp' then
    if v !~ '^\d{1,7}$' then return json_build_object('status', 'invalid'); end if;
  elsif p_key in ('delivery_cash_alert_hrs', 'return_defect_days', 'return_change_days') then
    if v !~ '^\d{1,3}$' or v::int < 1 then return json_build_object('status', 'invalid'); end if;
  else
    return json_build_object('status', 'not_allowed');
  end if;
  insert into app_settings (key, value) values (p_key, v)
  on conflict (key) do update set value = excluded.value;
  -- app_settings has no audit trigger, so log the change here
  insert into activity_log (actor, action, table_name, row_id, after)
  values ((select id from profiles where id = auth.uid()), 'update', 'app_settings', p_key, jsonb_build_object('key', p_key, 'value', v));
  return json_build_object('status', 'ok', 'key', p_key, 'value', v);
exception when invalid_datetime_format or datetime_field_overflow then
  return json_build_object('status', 'invalid');
end $$;

-- Cashier → pickup: a pre-order that's set up for delivery is the courier's job
create or replace function public.hq_fulfill_preorder(
  p_id bigint, p_lines jsonb, p_source_id int, p_pay_method_id int, p_event_id int default null,
  p_note text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v preorders%rowtype; r json; v_code text;
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  select * into v from preorders where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v.status in ('fulfilled', 'cancelled') then return json_build_object('status', 'already_' || v.status); end if;
  -- set up for delivery: the courier run books the sale, not the cashier
  if exists (select 1 from deliveries where preorder_id = p_id and status in ('confirmed', 'processing', 'out_for_delivery', 'failed')) then
    return json_build_object('status', 'has_delivery');
  end if;
  -- the game code is used now (if nobody used it at the stand in the meantime)
  select code into v_code from promo_codes where code = v.promo_code and claimed_at is not null and redeemed_at is null;
  r := hq_sell('sold', p_lines, p_source_id, p_event_id, p_pay_method_id, v_code, '{}',
               coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Pre-order ' || v.ref),
               v.name, v.phone, null);
  if r->>'status' <> 'ok' then return r; end if;
  update preorders set status = 'fulfilled', order_id = (r->>'order_id')::bigint, handled_by = auth.uid() where id = p_id;
  return json_build_object('status', 'ok', 'order_id', (r->>'order_id')::bigint, 'total', r->'total',
                           'promo_used', v_code is not null);
end $$;

-- Online orders → cancel: also cancels its delivery, so the caps are free again
create or replace function public.hq_preorder_set_status(p_id bigint, p_status text, p_reason text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v preorders%rowtype;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if coalesce(p_status, '') not in ('new', 'contacted', 'confirmed', 'cancelled') then
    return json_build_object('status', 'invalid');
  end if;
  select * into v from preorders where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v.status = 'fulfilled' then return json_build_object('status', 'already_fulfilled'); end if;
  -- an open delivery: cancel it with the pre-order (frees the caps); not once it's on the road
  if exists (select 1 from deliveries where preorder_id = p_id and status in ('out_for_delivery', 'failed')) then
    return json_build_object('status', 'delivery_in_progress');
  end if;
  if p_status <> 'cancelled' and exists (select 1 from deliveries where preorder_id = p_id and status in ('confirmed', 'processing')) then
    return json_build_object('status', 'has_delivery');
  end if;
  if p_status = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) < 2 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  update preorders set status = p_status, handled_by = auth.uid(),
         cancel_reason = case when p_status = 'cancelled' then left(btrim(p_reason), 200) end
   where id = p_id;
  if p_status = 'cancelled' then
    perform hq_delivery_log(d.id, 'cancelled', 'Pre-order cancelled: ' || btrim(p_reason))
      from deliveries d where d.preorder_id = p_id and d.status in ('confirmed', 'processing');
    update deliveries set status = 'cancelled', closed_at = now()
     where preorder_id = p_id and status in ('confirmed', 'processing');
  end if;
  return json_build_object('status', 'ok');
end $$;

-- Couriers (staff) can upload a proof photo for their own runs: receipts/deliveries/<delivery id>/...
create or replace function public.hq_can_delivery_path(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_name ~ '^deliveries/[0-9]{1,18}/[^/]+$'
              then hq_can_delivery(split_part(p_name, '/', 2)::bigint) else false end;
$$;
revoke all on function public.hq_can_delivery_path(text) from public, anon;
grant execute on function public.hq_can_delivery_path(text) to authenticated;
do $$ begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "hq receipts: couriers upload proof" on storage.objects;
    create policy "hq receipts: couriers upload proof" on storage.objects
      for insert to authenticated with check (bucket_id = 'receipts' and public.hq_can_delivery_path(name));
    drop policy if exists "hq receipts: couriers read proof" on storage.objects;
    create policy "hq receipts: couriers read proof" on storage.objects
      for select to authenticated using (bucket_id = 'receipts' and public.hq_can_delivery_path(name));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 9c) What the HQ screens read
-- ---------------------------------------------------------------------
-- Online orders list: now with the delivery details and the delivery's status
create or replace function public.hq_preorders(p_status text default null, p_limit int default 500) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  return json_build_object('status', 'ok',
    'counts', (select json_object_agg(s, n) from (select status s, count(*) n from preorders group by status) x),
    'demand', (select coalesce(json_agg(json_build_object('item', i.name, 'color', i.color, 'qty', q) order by q desc), '[]'::json)
               from (select l.item_id, sum(l.qty) q from preorder_lines l join preorders p on p.id = l.preorder_id
                     where p.status in ('new', 'contacted', 'confirmed') group by 1) d
               join inventory_items i on i.id = d.item_id),
    'preorders', coalesce((
      select json_agg(x order by x.created_at desc) from (
        select p.id, p.ref, p.name, p.phone, p.instagram, p.promo_code, p.note, p.status, p.channel,
               p.cancel_reason, p.order_id, p.created_at, p.updated_at, h.display_name as handled_by,
               p.fulfillment, p.zone_id, z.name as zone, z.governorate, p.address, p.landmark, p.maps_url,
               p.preferred_slot, p.pay_preference, p.delivery_fee,
               d.id as delivery_id, d.status as delivery_status,
               (select json_agg(json_build_object('item_id', l.item_id, 'item', i.name, 'color', i.color,
                                                  'qty', l.qty, 'unit_price', l.unit_price) order by l.id)
                  from preorder_lines l join inventory_items i on i.id = l.item_id where l.preorder_id = p.id) as lines,
               (select sum(l.qty * l.unit_price) from preorder_lines l where l.preorder_id = p.id) as total
        from preorders p left join profiles h on h.id = p.handled_by
        left join delivery_zones z on z.id = p.zone_id
        left join deliveries d on d.preorder_id = p.id
        where p_status is null or p.status = p_status
        order by p.created_at desc limit greatest(1, least(coalesce(p_limit, 500), 2000))) x), '[]'::json));
end $$;

-- Cashier: caps held for deliveries, per cap (only caps with something reserved)
create or replace function public.hq_reserved_caps() returns json
language sql stable security definer set search_path = public as $$
  select case when not hq_is_member() then json_build_object('status', 'not_signed_in')
    else json_build_object('status', 'ok', 'items', coalesce((
      select json_agg(json_build_object('item_id', l.item_id, 'reserved', sum_q)) from (
        select l.item_id, sum(l.qty)::int sum_q from delivery_lines l join deliveries d on d.id = l.delivery_id
         where d.status in ('confirmed', 'processing', 'out_for_delivery', 'failed') group by l.item_id) l), '[]'::json)) end;
$$;

-- Settings → Delivery + the forms: zones, methods, couriers (with their logins) and the delivery settings
create or replace function public.hq_delivery_refs() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := hq_is_admin();
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  return json_build_object('status', 'ok', 'admin', v_admin,
    'zones', coalesce((select json_agg(json_build_object('id', id, 'governorate', governorate, 'name', name, 'fee', fee,
                         'eta', eta, 'sort', sort, 'archived', archived_at is not null) order by governorate, sort, id)
                       from delivery_zones), '[]'::json),
    'methods', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'kind', kind,
                           'default_cost', case when v_admin then default_cost end, 'sort', sort, 'archived', archived_at is not null) order by sort, id)
                         from delivery_methods), '[]'::json),
    'couriers', case when v_admin then coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
                           'profile_id', c.profile_id, 'login', p.display_name, 'method_id', c.method_id, 'pay_per_run', c.pay_per_run,
                           'active', c.active) order by c.active desc, c.name) from couriers c left join profiles p on p.id = c.profile_id), '[]'::json)
                    else '[]'::json end,
    'my_courier', (select json_build_object('id', id, 'name', name) from couriers where profile_id = auth.uid() and active),
    'settings', case when v_admin then (select json_object_agg(key, value) from app_settings
                  where key in ('delivery_enabled', 'delivery_fee_mode', 'delivery_flat_fee', 'delivery_free_over_qty',
                                'delivery_cash_alert_egp', 'delivery_cash_alert_hrs', 'return_defect_days', 'return_change_days')) end,
    'pay_methods', coalesce((select json_agg(json_build_object('id', id, 'name', name) order by sort, id)
                             from payment_methods where archived_at is null and id is distinct from hq_cod_method()), '[]'::json),
    'cod_method_id', hq_cod_method());
end $$;

-- Settings → Delivery: add or edit a zone / method / courier (admins). p_id null = new.
create or replace function public.hq_delivery_save(p_table text, p_id int, p_row jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare v_id int;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if p_table = 'zone' then
    if p_id is null then
      insert into delivery_zones (governorate, name, fee, eta, sort)
      values (p_row->>'governorate', btrim(p_row->>'name'), coalesce((p_row->>'fee')::int, 80), nullif(btrim(coalesce(p_row->>'eta', '')), ''),
              coalesce((p_row->>'sort')::int, 0)) returning id into v_id;
    else
      update delivery_zones set governorate = coalesce(p_row->>'governorate', governorate), name = coalesce(btrim(p_row->>'name'), name),
             fee = coalesce((p_row->>'fee')::int, fee), eta = case when p_row ? 'eta' then nullif(btrim(coalesce(p_row->>'eta', '')), '') else eta end,
             archived_at = case when p_row ? 'archived' then case when (p_row->>'archived')::boolean then coalesce(archived_at, now()) end else archived_at end
       where id = p_id returning id into v_id;
    end if;
  elsif p_table = 'method' then
    if p_id is null then
      insert into delivery_methods (name, kind, default_cost, sort)
      values (btrim(p_row->>'name'), p_row->>'kind', coalesce((p_row->>'default_cost')::int, 0), coalesce((p_row->>'sort')::int, 0)) returning id into v_id;
    else
      update delivery_methods set name = coalesce(btrim(p_row->>'name'), name), kind = coalesce(p_row->>'kind', kind),
             default_cost = coalesce((p_row->>'default_cost')::int, default_cost),
             archived_at = case when p_row ? 'archived' then case when (p_row->>'archived')::boolean then coalesce(archived_at, now()) end else archived_at end
       where id = p_id returning id into v_id;
    end if;
  elsif p_table = 'courier' then
    if p_id is null then
      insert into couriers (name, phone, profile_id, method_id, pay_per_run)
      values (btrim(p_row->>'name'), nullif(btrim(coalesce(p_row->>'phone', '')), ''), nullif(p_row->>'profile_id', '')::uuid,
              nullif(p_row->>'method_id', '')::int, coalesce((p_row->>'pay_per_run')::int, 0)) returning id into v_id;
    else
      update couriers set name = coalesce(btrim(p_row->>'name'), name),
             phone = case when p_row ? 'phone' then nullif(btrim(coalesce(p_row->>'phone', '')), '') else phone end,
             profile_id = case when p_row ? 'profile_id' then nullif(p_row->>'profile_id', '')::uuid else profile_id end,
             method_id = case when p_row ? 'method_id' then nullif(p_row->>'method_id', '')::int else method_id end,
             pay_per_run = coalesce((p_row->>'pay_per_run')::int, pay_per_run),
             active = coalesce((p_row->>'active')::boolean, active)
       where id = p_id returning id into v_id;
    end if;
  else
    return json_build_object('status', 'invalid', 'field', 'table');
  end if;
  if v_id is null then return json_build_object('status', 'not_found'); end if;
  return json_build_object('status', 'ok', 'id', v_id);
exception
  when unique_violation then return json_build_object('status', 'duplicate');
  when check_violation or not_null_violation or invalid_text_representation or foreign_key_violation then
    return json_build_object('status', 'invalid');
end $$;

-- return windows: production defects 30 days, everything else 14 (25)
create or replace function public.return_request_submit(
  p_ref text, p_phone text, p_reason text, p_description text, p_item_id int default null, p_qty int default 1,
  p_hp text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v_phone text := shop_norm_phone(p_phone); v_p preorders%rowtype; v_d deliveries%rowtype;
        v_when timestamptz; v_limit int; v_ref text;
begin
  if coalesce(p_hp, '') <> '' then return json_build_object('status', 'ok', 'ref', 'RT-XXXXX'); end if;
  if coalesce(p_reason, '') not in ('production_defect', 'wrong_item', 'damaged_in_delivery', 'change_of_mind') then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  if char_length(btrim(coalesce(p_description, ''))) not between 10 and 1000 then
    return json_build_object('status', 'invalid', 'field', 'description');
  end if;
  select * into v_p from preorders where ref = upper(btrim(coalesce(p_ref, ''))) and phone = v_phone;
  if found then
    if v_p.status <> 'fulfilled' then return json_build_object('status', 'not_received_yet'); end if;
    select * into v_d from deliveries where preorder_id = v_p.id;
  else
    -- DL- orders (phone / Instagram) have no website pre-order
    select * into v_d from deliveries where preorder_id is null and ref = upper(btrim(coalesce(p_ref, ''))) and phone = v_phone;
    if not found then return json_build_object('status', 'not_found'); end if;
    if v_d.status <> 'delivered' then return json_build_object('status', 'not_received_yet'); end if;
    v_p.order_id := v_d.order_id; v_p.ref := v_d.ref; v_p.name := v_d.customer_name;
  end if;
  v_when := coalesce(v_d.delivered_at, (select created_at from orders where id = v_p.order_id));
  -- production defects: 30 days (Law 181/2018). Change of mind, wrong cap, damaged in delivery: 14 days.
  v_limit := case when p_reason = 'production_defect' then coalesce(nullif(shop_setting('return_defect_days'), '')::int, 30)
                  else coalesce(nullif(shop_setting('return_change_days'), '')::int, 14) end;
  if v_when < now() - make_interval(days => v_limit) then
    return json_build_object('status', 'too_late', 'days', v_limit);
  end if;
  if (select count(*) from return_requests where phone = v_phone and created_at > now() - interval '24 hours') >= 3 then
    return json_build_object('status', 'too_many');
  end if;
  if p_item_id is not null and not exists (select 1 from preorder_lines where preorder_id = v_p.id and item_id = p_item_id)
                            and not exists (select 1 from delivery_lines where delivery_id = v_d.id and item_id = p_item_id) then
    return json_build_object('status', 'invalid', 'field', 'item');
  end if;
  loop
    v_ref := 'RT-' || string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
             from generate_series(1, 5);
    exit when not exists (select 1 from return_requests where ref = v_ref);
  end loop;
  insert into return_requests (ref, order_id, delivery_id, preorder_ref, customer_name, phone, item_id, qty, reason, description)
  values (v_ref, v_p.order_id, v_d.id, v_p.ref, v_p.name, v_phone, p_item_id, greatest(1, least(coalesce(p_qty, 1), 20)),
          p_reason, left(btrim(p_description), 1000));
  return json_build_object('status', 'ok', 'ref', v_ref);
end $$;

-- courier rules (29), only if 29 was run
do $refresh$ begin
  if exists (select 1 from pg_constraint where conname = 'profiles_role_check' and pg_get_constraintdef(oid) like '%courier%') then
    execute $f$create or replace function public.hq_set_member(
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
end $$;$f$;
    execute $f$create or replace function public.hq_delivery_update(p_id bigint, p_patch jsonb) returns json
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
end $$;$f$;
  end if;
end $refresh$;

-- every permission the website and HQ need (27)
do $$
declare g record;
begin
  for g in select * from (values
    -- website (public key) + HQ
    ('public.shop_delivery_options()', 'anon, authenticated'),
    ('public.preorder_submit_v2(text, text, text, jsonb, text, text, text, text, int, text, text, text, text, text)', 'anon, authenticated'),
    ('public.preorder_track_v2(text, text)', 'anon, authenticated'),
    ('public.return_request_submit(text, text, text, text, int, int, text)', 'anon, authenticated'),
    ('public.preorder_submit(text, text, text, jsonb, text, text, text)', 'anon, authenticated'),
    ('public.preorder_track(text, text)', 'anon, authenticated'),
    -- HQ only (each function checks admin / courier itself)
    ('public.hq_stock_available(int)', 'authenticated'),
    ('public.hq_delivery_from_preorder(bigint, int, int, date, int, text, int, jsonb, text, int, text)', 'authenticated'),
    ('public.hq_delivery_create(text, text, int, text, jsonb, int, int, text, text, text, int, date, int, text, int, text)', 'authenticated'),
    ('public.hq_delivery_assign(bigint, int, int, date, int, int, text)', 'authenticated'),
    ('public.hq_delivery_set_status(bigint, text, text, text, numeric, int)', 'authenticated'),
    ('public.hq_courier_settle(int, numeric, int, numeric, text)', 'authenticated'),
    ('public.hq_deliveries(text, date, date, int)', 'authenticated'),
    ('public.hq_delivery_dashboard(date, date)', 'authenticated'),
    ('public.hq_returns(text)', 'authenticated'),
    ('public.hq_return_update(bigint, text, text, text, numeric, int, boolean)', 'authenticated'),
    ('public.hq_return_add_photo(bigint, text)', 'authenticated'),
    ('public.hq_reserved_caps()', 'authenticated'),
    ('public.hq_delivery_refs()', 'authenticated'),
    ('public.hq_delivery_save(text, int, jsonb)', 'authenticated'),
    ('public.hq_can_delivery_path(text)', 'authenticated'),
    ('public.hq_preorders(text, int)', 'authenticated'),
    ('public.hq_set_setting(text, text)', 'authenticated'),
    ('public.hq_preorder_set_status(bigint, text, text)', 'authenticated'),
    ('public.hq_fulfill_preorder(bigint, jsonb, int, int, int, text)', 'authenticated'),
    ('public.hq_my_profile()', 'authenticated'),
    ('public.hq_update_my_profile(text, text, text, text)', 'authenticated')
  ) as t(fn, who) loop
    if to_regprocedure(g.fn) is not null then
      execute format('grant execute on function %s to %s', g.fn, g.who);
    end if;
  end loop;
end $$;

-- tell the API to pick up the change right away
notify pgrst, 'reload schema';

-- check: every row should say true
select fn as website_function, has_function_privilege('anon', fn, 'execute') as website_can_use
from (values ('public.shop_delivery_options()'),
             ('public.preorder_submit_v2(text, text, text, jsonb, text, text, text, text, int, text, text, text, text, text)'),
             ('public.preorder_track_v2(text, text)'),
             ('public.return_request_submit(text, text, text, text, int, int, text)')) as t(fn);

-- check: true = the Online orders list has the delivery details again
select pg_get_functiondef('public.hq_preorders(text, int)'::regprocedure) like '%fulfillment%' as online_orders_list_up_to_date;
