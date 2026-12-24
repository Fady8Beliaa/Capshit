-- =====================================================================
-- cap'S,hit HQ: 25 RETURN WINDOWS  (run after 24-hq-delivery.sql)
--
-- Production defects: 30 days from delivery (setting return_defect_days).
-- Everything else (change of mind, wrong cap, damaged in delivery):
-- 14 days from delivery (setting return_change_days).
-- Before this, wrong cap and damaged in delivery also got 30 days.
--
-- Replaces one function (return_request_submit). Changes no data, no
-- numbers. Safe to re-run.
-- =====================================================================

do $$ begin
  if to_regprocedure('public.return_request_submit(text,text,text,text,int,int,text)') is null then
    raise exception 'Run 24-hq-delivery.sql first. Nothing changed.';
  end if;
end $$;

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

-- make sure the two windows are set (keeps any value already saved in HQ Settings)
insert into public.app_settings (key, value) values ('return_defect_days', '30'), ('return_change_days', '14')
on conflict (key) do nothing;

select 'return windows set' as status,
       (select value from public.app_settings where key = 'return_defect_days') as defect_days,
       (select value from public.app_settings where key = 'return_change_days') as other_days;
