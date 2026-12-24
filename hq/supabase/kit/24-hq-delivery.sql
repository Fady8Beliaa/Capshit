-- =====================================================================
-- cap'S,hit HQ: 24 DELIVERY + RETURNS  (run after 20, 21, 22, 23; staging first)
-- (was 22-hq-delivery.sql: renamed, 22 is already 22-hq-settings.sql)
--
-- Flow:  confirmed → processing → out_for_delivery → delivered
--                                        ↘ failed → (retry) out_for_delivery
--                                                 ↘ returned (back to us)
--        confirmed / processing can also be cancelled.
--
-- Stock:  confirmed = caps RESERVED (the cashier can't sell them at a stand)
--         delivered = a real sale through hq_sell (stock + money + promo)
--         returned / cancelled = reservation released
-- Money:  cash on delivery is booked to "Courier cash (COD)" until the
--         courier hands it over (settlement), then it moves to Cash/InstaPay…
--         Delivery fee = income "Delivery fees". Courier pay = expense "Delivery".
-- Returns: customers report a production defect (30 days) or change of mind
--         (14 days, unused) with their PO code + phone; admins resolve with a
--         replacement, refund or repair.
--
-- ADD-ONLY: new tables, new rows in lists (payment method, categories, source
-- settings). hq_expected_balance gets two extra terms that are 0 until the
-- first settlement, so every existing number stays the same. Safe to re-run.
-- =====================================================================

do $$ begin
  if to_regclass('public.preorders') is null or to_regprocedure('public.hq_notify(text,text,text,text,text,text,text)') is null
     or to_regprocedure('public.hq_set_setting(text,text)') is null then
    raise exception 'Run 20-hq-preorders.sql, 21-hq-notifications.sql, 22-hq-settings.sql and 23-no-new-codes.sql first. Nothing changed.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1) Lists + settings (all editable later from HQ Settings)
-- ---------------------------------------------------------------------
insert into public.payment_methods (name, sort) values ('Courier cash (COD)', 9) on conflict do nothing;
insert into public.money_categories (kind, name, color, sort) values
  ('expense', 'Delivery', '#B23A3A', 9),
  ('expense', 'Refunds',  '#8A8D91', 10),
  ('income',  'Delivery fees', '#6B7A3A', 9)
on conflict do nothing;

insert into public.app_settings (key, value) values
  ('delivery_enabled',        'true'),
  ('delivery_fee_mode',       'flat'),   -- 'flat' = one fee (80 EGP) · 'zone' = fee per area · 'free' = no fee
  ('delivery_flat_fee',       '80'),
  ('delivery_free_over_qty',  '0'),      -- e.g. '2' = free delivery from 2 caps; 0 = off
  ('delivery_cash_alert_egp', '1500'),   -- alert when a courier holds more than this …
  ('delivery_cash_alert_hrs', '24'),     -- … for longer than this
  ('return_defect_days',      '30'),
  ('return_change_days',      '14')
on conflict (key) do nothing;

create table if not exists public.delivery_zones (
  id          serial primary key,
  governorate text not null check (governorate in ('Cairo', 'Giza')),
  name        text not null check (char_length(name) between 2 and 60),
  fee         int  not null default 80 check (fee between 0 and 5000),
  eta         text check (char_length(eta) <= 40),            -- shown to customers, e.g. '1–2 days'
  sort        int  not null default 0,
  archived_at timestamptz
);
create unique index if not exists delivery_zones_name_uniq on public.delivery_zones (governorate, lower(name));

insert into public.delivery_zones (governorate, name, fee, eta, sort) values
  ('Cairo', 'Nasr City', 80, '1–2 days', 1), ('Cairo', 'Heliopolis', 80, '1–2 days', 2),
  ('Cairo', 'New Cairo / Fifth Settlement', 80, '1–2 days', 3), ('Cairo', 'Maadi', 80, '1–2 days', 4),
  ('Cairo', 'Downtown / Zamalek', 80, '1–2 days', 5), ('Cairo', 'Shorouk / Madinaty / Rehab', 80, '2–3 days', 6),
  ('Cairo', 'Mokattam', 80, '1–2 days', 7), ('Cairo', 'Other Cairo', 80, '2–3 days', 8),
  ('Giza', 'Dokki / Mohandessin / Agouza', 80, '1–2 days', 10), ('Giza', 'Haram / Faisal', 80, '2–3 days', 11),
  ('Giza', '6th of October', 80, '2–3 days', 12), ('Giza', 'Sheikh Zayed', 80, '2–3 days', 13),
  ('Giza', 'Other Giza', 80, '2–3 days', 14)
on conflict do nothing;

create table if not exists public.delivery_methods (
  id           serial primary key,
  name         text not null check (char_length(name) between 2 and 40),
  kind         text not null check (kind in ('in_house', 'company', 'ride_hailing', 'pickup')),
  default_cost int  not null default 0 check (default_cost between 0 and 5000),   -- what one delivery costs US
  sort         int  not null default 0,
  archived_at  timestamptz
);
create unique index if not exists delivery_methods_name_uniq on public.delivery_methods (lower(name));
insert into public.delivery_methods (name, kind, default_cost, sort) values
  ('In-house courier', 'in_house', 0, 1), ('Courier company', 'company', 60, 2),
  ('Uber / InDrive', 'ride_hailing', 0, 3), ('Pickup (event / meetup)', 'pickup', 0, 4)
on conflict do nothing;

create table if not exists public.couriers (
  id          serial primary key,
  name        text not null check (char_length(name) between 2 and 60),
  phone       text check (char_length(phone) <= 20),
  profile_id  uuid unique references public.profiles(id),    -- set it if the courier signs in to HQ
  method_id   int  references public.delivery_methods(id),
  pay_per_run int  not null default 0 check (pay_per_run between 0 and 5000), -- what we pay them per delivery
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2) Deliveries
-- ---------------------------------------------------------------------
create table if not exists public.deliveries (
  id              bigserial primary key,
  preorder_id     bigint unique references public.preorders(id),
  ref             text not null unique,                          -- = the PO- code when it comes from a pre-order
  customer_name   text not null check (char_length(customer_name) between 2 and 80),
  phone           text not null check (char_length(phone) between 10 and 15),
  zone_id         int  references public.delivery_zones(id),
  address         text check (char_length(address) <= 300),
  landmark        text check (char_length(landmark) <= 150),
  maps_url        text check (char_length(maps_url) <= 500),
  preferred_slot  text check (char_length(preferred_slot) <= 60),
  status          text not null default 'confirmed'
                  check (status in ('confirmed', 'processing', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled')),
  method_id       int  not null references public.delivery_methods(id),
  courier_id      int  references public.couriers(id),
  source_id       int  not null references public.sources(id),
  scheduled_for   date,
  payment_timing  text not null default 'cod' check (payment_timing in ('cod', 'prepaid')),
  pay_method_id   int  references public.payment_methods(id),      -- prepaid: how they paid · cod: how they'll pay at the door
  fee_charged     int  not null default 0 check (fee_charged between 0 and 5000),
  courier_cost    int  not null default 0 check (courier_cost between 0 and 5000),
  promo_code      text,
  collected       numeric(12,2),                                  -- what the courier actually collected
  collected_method_id int references public.payment_methods(id),
  attempts        int  not null default 0,
  last_fail_reason text check (char_length(last_fail_reason) <= 200),
  order_id        bigint unique references public.orders(id),     -- the sale, once delivered
  fee_income_id   bigint references public.other_income(id),
  cost_expense_id bigint references public.expenses(id),
  settlement_id   bigint,
  note            text check (char_length(note) <= 500),
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz,
  delivered_at    timestamptz,
  closed_at       timestamptz                                     -- delivered / returned / cancelled
);
create index if not exists deliveries_status_idx  on public.deliveries (status, scheduled_for);
create index if not exists deliveries_courier_idx on public.deliveries (courier_id, status);
create index if not exists deliveries_phone_idx   on public.deliveries (phone);

create table if not exists public.delivery_lines (
  id          bigserial primary key,
  delivery_id bigint not null references public.deliveries(id),
  item_id     int    not null references public.inventory_items(id),
  qty         int    not null check (qty between 1 and 50),
  unit_price  int    not null check (unit_price >= 0)
);
create index if not exists delivery_lines_d_idx on public.delivery_lines (delivery_id);
create index if not exists delivery_lines_item_idx on public.delivery_lines (item_id);

-- timeline: every status change (+ optional proof photo path in the receipts bucket)
create table if not exists public.delivery_events (
  id          bigserial primary key,
  delivery_id bigint not null references public.deliveries(id),
  status      text not null,
  note        text check (char_length(note) <= 300),
  proof_path  text check (char_length(proof_path) <= 300),
  by_user     uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists delivery_events_d_idx on public.delivery_events (delivery_id, created_at);

-- courier hands over the cash they collected
create table if not exists public.courier_settlements (
  id             bigserial primary key,
  courier_id     int not null references public.couriers(id),
  handed         numeric(12,2) not null check (handed >= 0),
  fee_kept       numeric(12,2) not null default 0 check (fee_kept >= 0),   -- courier pay taken from the cash
  to_method_id   int not null references public.payment_methods(id),      -- where the cash went (Cash, InstaPay…)
  expense_id     bigint references public.expenses(id),
  note           text check (char_length(note) <= 300),
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  voided_by      uuid references public.profiles(id),
  void_reason    text check (char_length(void_reason) <= 200)
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'deliveries_settlement_fk') then
    alter table public.deliveries add constraint deliveries_settlement_fk
      foreign key (settlement_id) references public.courier_settlements(id);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3) Returns (production defects first)
-- ---------------------------------------------------------------------
create table if not exists public.return_requests (
  id            bigserial primary key,
  ref           text not null unique,                             -- RT-XXXXX
  order_id      bigint references public.orders(id),
  delivery_id   bigint references public.deliveries(id),
  preorder_ref  text,
  customer_name text check (char_length(customer_name) <= 80),
  phone         text not null check (char_length(phone) between 10 and 15),
  item_id       int references public.inventory_items(id),
  qty           int not null default 1 check (qty between 1 and 20),
  reason        text not null check (reason in ('production_defect', 'wrong_item', 'damaged_in_delivery', 'change_of_mind')),
  description   text check (char_length(description) <= 1000),
  photo_paths   text[] not null default '{}',
  status        text not null default 'requested'
                check (status in ('requested', 'approved', 'rejected', 'received', 'resolved')),
  resolution    text check (resolution in ('replacement', 'refund', 'repair')),
  refund_amount numeric(12,2) check (refund_amount >= 0),
  refund_expense_id bigint references public.expenses(id),
  replacement_order_id bigint references public.orders(id),
  restock_adjust_id bigint references public.stock_adjustments(id),
  admin_note    text check (char_length(admin_note) <= 500),
  handled_by    uuid references public.profiles(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);
create index if not exists return_requests_status_idx on public.return_requests (status, created_at desc);

-- touch + audit (same as the rest of HQ)
do $$
declare t text;
begin
  foreach t in array array['deliveries', 'return_requests'] loop
    execute format('drop trigger if exists hq_touch on public.%I', t);
    execute format('create trigger hq_touch before update on public.%I for each row execute function public.hq_touch()', t);
  end loop;
  foreach t in array array['delivery_zones', 'delivery_methods', 'couriers', 'deliveries', 'delivery_lines',
                           'courier_settlements', 'return_requests'] loop
    execute format('drop trigger if exists hq_audit on public.%I', t);
    execute format('create trigger hq_audit after insert or update or delete on public.%I for each row execute function public.hq_audit()', t);
  end loop;
end $$;

-- pre-orders from the website can now say "deliver to me"
alter table public.preorders add column if not exists fulfillment text not null default 'pickup';
alter table public.preorders add column if not exists zone_id int references public.delivery_zones(id);
alter table public.preorders add column if not exists address text check (char_length(address) <= 300);
alter table public.preorders add column if not exists landmark text check (char_length(landmark) <= 150);
alter table public.preorders add column if not exists maps_url text check (char_length(maps_url) <= 500);
alter table public.preorders add column if not exists preferred_slot text check (char_length(preferred_slot) <= 60);
alter table public.preorders add column if not exists pay_preference text;
alter table public.preorders add column if not exists delivery_fee int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'preorders_fulfillment_chk') then
    alter table public.preorders add constraint preorders_fulfillment_chk check (fulfillment in ('pickup', 'delivery'));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) Helpers
-- ---------------------------------------------------------------------
create or replace function public.hq_cod_method() returns int
language sql stable security definer set search_path = public as $$
  select id from payment_methods where lower(name) = 'courier cash (cod)';
$$;
create or replace function public.hq_category(p_kind text, p_name text) returns int
language sql stable security definer set search_path = public as $$
  select id from money_categories where kind = p_kind and lower(name) = lower(p_name) and archived_at is null;
$$;

-- caps promised to open deliveries (not delivered / returned / cancelled yet)
create or replace function public.hq_stock_reserved(p_item int, p_except_delivery bigint default null) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(l.qty), 0)::int from delivery_lines l join deliveries d on d.id = l.delivery_id
   where l.item_id = p_item and d.status in ('confirmed', 'processing', 'out_for_delivery', 'failed')
     and d.id is distinct from p_except_delivery;
$$;
create or replace function public.hq_stock_available(p_item int) returns int
language sql stable security definer set search_path = public as $$
  select hq_stock_left(p_item) - hq_stock_reserved(p_item);
$$;

-- The cashier can't sell caps that are reserved for a delivery.
-- (A delivery's own sale passes its id in hq.delivery_sell so its reservation doesn't block it.)
create or replace function public.hq_reserve_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_except bigint := nullif(current_setting('hq.delivery_sell', true), '')::bigint;
        v_free int;
begin
  if new.kind in ('sold', 'kept') and new.voided_at is null then
    v_free := hq_stock_left(new.item_id) - hq_stock_reserved(new.item_id, v_except);
    -- hq_stock_left already counts this new row (AFTER trigger), so free must stay ≥ 0
    if v_free < 0 then
      raise exception 'reserved_for_delivery: only % of this cap are free, the rest are reserved for deliveries',
        greatest(v_free + new.qty, 0) using errcode = 'P0001';
    end if;
  end if;
  return null;
end $$;
drop trigger if exists hq_reserve_guard on public.inventory_moves;
create constraint trigger hq_reserve_guard after insert on public.inventory_moves
  for each row execute function public.hq_reserve_guard();

create or replace function public.hq_delivery_fee(p_zone int, p_qty int) returns int
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(shop_setting('delivery_fee_mode'), 'zone') = 'free' then 0
    when coalesce(nullif(shop_setting('delivery_free_over_qty'), '')::int, 0) > 0
         and p_qty >= shop_setting('delivery_free_over_qty')::int then 0
    when shop_setting('delivery_fee_mode') = 'flat' then coalesce(nullif(shop_setting('delivery_flat_fee'), '')::int, 0)
    else coalesce((select fee from delivery_zones where id = p_zone and archived_at is null),
                  nullif(shop_setting('delivery_flat_fee'), '')::int, 0) end;
$$;

create or replace function public.hq_delivery_log(p_id bigint, p_status text, p_note text default null, p_proof text default null)
returns void language sql security definer set search_path = public as $$
  insert into delivery_events (delivery_id, status, note, proof_path)
  values (p_id, p_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''), nullif(btrim(coalesce(p_proof, '')), ''));
$$;

-- can this user work on this delivery? admins: all · staff: only ones assigned to their courier profile
create or replace function public.hq_can_delivery(p_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select hq_is_admin() or exists (select 1 from deliveries d join couriers c on c.id = d.courier_id
                                   where d.id = p_id and c.profile_id = auth.uid());
$$;

-- money per payment method now also counts courier settlements (0 until the first one)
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
-- 5) PUBLIC (website)
-- ---------------------------------------------------------------------
create or replace function public.shop_delivery_options() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('status', 'ok',
    'enabled', coalesce(shop_setting('delivery_enabled'), 'true') = 'true',
    'fee_mode', coalesce(shop_setting('delivery_fee_mode'), 'zone'),
    'flat_fee', coalesce(nullif(shop_setting('delivery_flat_fee'), '')::int, 0),
    'free_over_qty', coalesce(nullif(shop_setting('delivery_free_over_qty'), '')::int, 0),
    'zones', coalesce((select json_agg(json_build_object('id', id, 'governorate', governorate, 'name', name,
                                                         'fee', hq_delivery_fee(id, 1), 'eta', eta) order by sort, id)
                       from delivery_zones where archived_at is null), '[]'::json),
    'pay_options', json_build_array('cash_on_delivery', 'instapay_on_delivery', 'wallet_on_delivery', 'prepaid_instapay'));
$$;

-- Same as preorder_submit, plus delivery details. p_fulfillment = 'pickup' | 'delivery'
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
  v_fee := hq_delivery_fee(p_zone_id, v_qty);
  update preorders set fulfillment = 'delivery', zone_id = p_zone_id,
         address = left(btrim(p_address), 300), landmark = nullif(left(btrim(coalesce(p_landmark, '')), 150), ''),
         maps_url = case when p_maps_url ~* '^https://' then left(btrim(p_maps_url), 500) end,
         preferred_slot = nullif(left(btrim(coalesce(p_slot, '')), 60), ''), pay_preference = p_pay, delivery_fee = v_fee
   where ref = r->>'ref';
  return (r::jsonb || jsonb_build_object('delivery_fee', v_fee,
                                         'grand_total', coalesce((r->>'total')::numeric, 0) + v_fee))::json;
end $$;

-- Tracking: PO code + phone → pre-order AND delivery timeline
create or replace function public.preorder_track_v2(p_ref text, p_phone text) returns json
language sql stable security definer set search_path = public as $$
  select coalesce((
    select json_build_object('status', 'ok', 'ref', p.ref, 'state', p.status, 'created_at', p.created_at,
             'fulfillment', p.fulfillment,
             'items', (select json_agg(json_build_object('item_id', l.item_id, 'name', i.name, 'qty', l.qty, 'unit_price', l.unit_price))
                       from preorder_lines l join inventory_items i on i.id = l.item_id where l.preorder_id = p.id),
             'delivery', (select json_build_object(
                                'status', d.status, 'zone', z.name, 'scheduled_for', d.scheduled_for,
                                'fee', d.fee_charged, 'attempts', d.attempts,
                                'timeline', (select json_agg(json_build_object('status', e.status, 'at', e.created_at) order by e.created_at)
                                             from delivery_events e where e.delivery_id = d.id
                                               and e.status in ('confirmed', 'processing', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled')))
                          from deliveries d left join delivery_zones z on z.id = d.zone_id where d.preorder_id = p.id))
    from preorders p
    where p.ref = upper(btrim(coalesce(p_ref, ''))) and p.phone = shop_norm_phone(p_phone)),
    -- DL- orders (phone / Instagram) have no website pre-order
    (select json_build_object('status', 'ok', 'ref', d.ref,
             'state', case d.status when 'delivered' then 'fulfilled' when 'returned' then 'cancelled' when 'cancelled' then 'cancelled' else 'confirmed' end,
             'created_at', d.created_at, 'fulfillment', 'delivery',
             'items', (select json_agg(json_build_object('item_id', l.item_id, 'name', i.name, 'qty', l.qty, 'unit_price', l.unit_price))
                       from delivery_lines l join inventory_items i on i.id = l.item_id where l.delivery_id = d.id),
             'delivery', json_build_object('status', d.status, 'zone', z.name, 'scheduled_for', d.scheduled_for,
                                'fee', d.fee_charged, 'attempts', d.attempts,
                                'timeline', (select json_agg(json_build_object('status', e.status, 'at', e.created_at) order by e.created_at)
                                             from delivery_events e where e.delivery_id = d.id
                                               and e.status in ('confirmed', 'processing', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled'))))
       from deliveries d left join delivery_zones z on z.id = d.zone_id
      where d.preorder_id is null and d.ref = upper(btrim(coalesce(p_ref, ''))) and d.phone = shop_norm_phone(p_phone)),
    json_build_object('status', 'not_found'));
$$;

-- Customer reports a problem: PO code + phone, reason, what happened (+ photos uploaded by HQ later)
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
  v_limit := case when p_reason = 'change_of_mind' then coalesce(nullif(shop_setting('return_change_days'), '')::int, 14)
                  else coalesce(nullif(shop_setting('return_defect_days'), '')::int, 30) end;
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

-- ---------------------------------------------------------------------
-- 6) HQ: create + move deliveries
-- ---------------------------------------------------------------------
-- (an earlier copy of this file had 9 arguments: drop it so only the new one exists)
drop function if exists public.hq_delivery_from_preorder(bigint, int, int, date, int, text, int, jsonb, text);
-- Confirm a website pre-order as a delivery (reserves the caps).
-- p_lines optional: [{"item_id":1,"qty":1,"price":400}] to fix prices (e.g. the Xmas cap)
create or replace function public.hq_delivery_from_preorder(
  p_preorder_id bigint, p_method_id int, p_courier_id int default null, p_scheduled_for date default null,
  p_fee int default null, p_payment_timing text default 'cod', p_pay_method_id int default null,
  p_lines jsonb default null, p_note text default null,
  p_zone_id int default null, p_address text default null      -- for older orders whose address is only in the note
) returns json
language plpgsql security definer set search_path = public as $$
declare v preorders%rowtype; v_id bigint; v_src int; r record; v_qty int;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  select * into v from preorders where id = p_preorder_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if p_zone_id is not null then
    if not exists (select 1 from delivery_zones where id = p_zone_id and archived_at is null) then
      return json_build_object('status', 'invalid', 'field', 'zone');
    end if;
    v.zone_id := p_zone_id;
  end if;
  if nullif(btrim(coalesce(p_address, '')), '') is not null then v.address := left(btrim(p_address), 300); end if;
  if v.status in ('fulfilled', 'cancelled') then return json_build_object('status', 'already_' || v.status); end if;
  if exists (select 1 from deliveries where preorder_id = v.id) then return json_build_object('status', 'already_has_delivery'); end if;
  if not exists (select 1 from delivery_methods where id = p_method_id and archived_at is null) then
    return json_build_object('status', 'invalid', 'field', 'method');
  end if;
  if p_courier_id is not null and not exists (select 1 from couriers where id = p_courier_id and active) then
    return json_build_object('status', 'invalid', 'field', 'courier');
  end if;
  if coalesce(p_payment_timing, '') not in ('cod', 'prepaid')
     or (p_payment_timing = 'prepaid' and not exists (select 1 from payment_methods where id = p_pay_method_id and archived_at is null)) then
    return json_build_object('status', 'invalid', 'field', 'payment');
  end if;
  if char_length(btrim(coalesce(v.address, ''))) < 8 and (select kind from delivery_methods where id = p_method_id) <> 'pickup' then
    return json_build_object('status', 'invalid', 'field', 'address');
  end if;
  select id into v_src from sources where lower(name) = case when v.channel = 'instagram' then 'instagram' else 'online shop' end;
  v_src := coalesce(v_src, (select id from sources where needs_event = false and archived_at is null order by sort limit 1));

  -- the caps to reserve (default: the pre-order lines; prices must be known now)
  create temp table if not exists _dl (item_id int, qty int, price int) on commit drop;
  truncate _dl;
  if p_lines is not null then
    insert into _dl select (l->>'item_id')::int, (l->>'qty')::int, (l->>'price')::numeric::int from jsonb_array_elements(p_lines) l;
  else
    insert into _dl select item_id, qty, unit_price from preorder_lines where preorder_id = v.id;
  end if;
  if not exists (select 1 from _dl) or exists (select 1 from _dl d left join inventory_items i on i.id = d.item_id
              where i.id is null or i.archived_at is not null or coalesce(d.qty, 0) not between 1 and 50 or d.price is null or d.price < 0) then
    return json_build_object('status', 'invalid', 'field', 'lines', 'hint', 'set a price for every cap (coming-soon caps have none yet)');
  end if;

  -- enough free stock? (lock caps in id order like hq_sell)
  perform 1 from inventory_items where id in (select item_id from _dl) order by id for update;
  for r in select item_id, sum(qty) q from _dl group by 1 loop
    if r.q > hq_stock_available(r.item_id) then
      return json_build_object('status', 'not_enough', 'item_id', r.item_id, 'available', hq_stock_available(r.item_id));
    end if;
  end loop;
  select sum(qty) into v_qty from _dl;

  insert into deliveries (preorder_id, ref, customer_name, phone, zone_id, address, landmark, maps_url, preferred_slot,
                          method_id, courier_id, source_id, scheduled_for, payment_timing, pay_method_id,
                          fee_charged, courier_cost, promo_code, note)
  values (v.id, v.ref, v.name, v.phone, v.zone_id, v.address, v.landmark, v.maps_url, v.preferred_slot,
          p_method_id, p_courier_id, v_src, p_scheduled_for, p_payment_timing,
          case when p_payment_timing = 'prepaid' then p_pay_method_id end,
          coalesce(p_fee, v.delivery_fee, hq_delivery_fee(v.zone_id, v_qty)),
          coalesce((select pay_per_run from couriers where id = p_courier_id), (select default_cost from delivery_methods where id = p_method_id), 0),
          v.promo_code, nullif(left(btrim(coalesce(p_note, v.note, '')), 500), ''))
  returning id into v_id;
  insert into delivery_lines (delivery_id, item_id, qty, unit_price) select v_id, item_id, sum(qty), max(price) from _dl group by item_id;
  update preorders set status = 'confirmed', handled_by = auth.uid(), fulfillment = 'delivery',
         zone_id = coalesce(v.zone_id, zone_id), address = coalesce(v.address, address) where id = v.id;
  perform hq_delivery_log(v_id, 'confirmed', 'caps reserved');
  return json_build_object('status', 'ok', 'delivery_id', v_id, 'ref', v.ref);
end $$;

-- Phone / Instagram / special orders without a website pre-order
create or replace function public.hq_delivery_create(
  p_name text, p_phone text, p_zone_id int, p_address text, p_lines jsonb, p_method_id int, p_source_id int,
  p_landmark text default null, p_maps_url text default null, p_slot text default null, p_courier_id int default null,
  p_scheduled_for date default null, p_fee int default null, p_payment_timing text default 'cod',
  p_pay_method_id int default null, p_note text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v_ref text; v_id bigint; r record; v_qty int; v_phone text := shop_norm_phone(p_phone);
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then return json_build_object('status', 'invalid', 'field', 'name'); end if;
  if length(v_phone) not between 10 and 15 then return json_build_object('status', 'invalid', 'field', 'phone'); end if;
  if not exists (select 1 from sources where id = p_source_id and archived_at is null and not needs_event) then
    return json_build_object('status', 'invalid', 'field', 'source');
  end if;
  if not exists (select 1 from delivery_methods where id = p_method_id and archived_at is null) then
    return json_build_object('status', 'invalid', 'field', 'method');
  end if;
  if (select kind from delivery_methods where id = p_method_id) <> 'pickup'
     and (char_length(btrim(coalesce(p_address, ''))) < 8 or not exists (select 1 from delivery_zones where id = p_zone_id)) then
    return json_build_object('status', 'invalid', 'field', 'address');
  end if;
  if coalesce(p_payment_timing, '') not in ('cod', 'prepaid')
     or (p_payment_timing = 'prepaid' and not exists (select 1 from payment_methods where id = p_pay_method_id and archived_at is null)) then
    return json_build_object('status', 'invalid', 'field', 'payment');
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 20
     or exists (select 1 from jsonb_array_elements(p_lines) l left join inventory_items i on i.id = (l->>'item_id')::int
                where i.id is null or i.archived_at is not null or coalesce((l->>'qty')::int, 0) not between 1 and 50
                   or coalesce((l->>'price')::numeric, -1) < 0) then
    return json_build_object('status', 'invalid', 'field', 'lines');
  end if;
  perform 1 from inventory_items where id in (select (l->>'item_id')::int from jsonb_array_elements(p_lines) l) order by id for update;
  for r in select (l->>'item_id')::int item_id, sum((l->>'qty')::int) q from jsonb_array_elements(p_lines) l group by 1 loop
    if r.q > hq_stock_available(r.item_id) then
      return json_build_object('status', 'not_enough', 'item_id', r.item_id, 'available', hq_stock_available(r.item_id));
    end if;
  end loop;
  select sum((l->>'qty')::int) into v_qty from jsonb_array_elements(p_lines) l;
  loop
    v_ref := 'DL-' || string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
             from generate_series(1, 5);
    exit when not exists (select 1 from deliveries where ref = v_ref);
  end loop;
  insert into deliveries (ref, customer_name, phone, zone_id, address, landmark, maps_url, preferred_slot, method_id,
                          courier_id, source_id, scheduled_for, payment_timing, pay_method_id, fee_charged, courier_cost, note)
  values (v_ref, left(btrim(p_name), 80), v_phone, p_zone_id, nullif(left(btrim(coalesce(p_address, '')), 300), ''),
          nullif(left(btrim(coalesce(p_landmark, '')), 150), ''),
          case when p_maps_url ~* '^https://' then left(btrim(p_maps_url), 500) end,
          nullif(left(btrim(coalesce(p_slot, '')), 60), ''), p_method_id, p_courier_id, p_source_id, p_scheduled_for,
          p_payment_timing, case when p_payment_timing = 'prepaid' then p_pay_method_id end,
          coalesce(p_fee, hq_delivery_fee(p_zone_id, v_qty)),
          coalesce((select pay_per_run from couriers where id = p_courier_id), (select default_cost from delivery_methods where id = p_method_id), 0),
          nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  returning id into v_id;
  insert into delivery_lines (delivery_id, item_id, qty, unit_price)
  select v_id, (l->>'item_id')::int, sum((l->>'qty')::int), max((l->>'price')::numeric::int)
  from jsonb_array_elements(p_lines) l group by (l->>'item_id')::int;
  perform hq_delivery_log(v_id, 'confirmed', 'caps reserved');
  return json_build_object('status', 'ok', 'delivery_id', v_id, 'ref', v_ref);
end $$;

-- Edit who/when/how much before it goes out
create or replace function public.hq_delivery_assign(
  p_id bigint, p_courier_id int default null, p_method_id int default null, p_scheduled_for date default null,
  p_fee int default null, p_courier_cost int default null, p_note text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v deliveries%rowtype;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  select * into v from deliveries where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v.status not in ('confirmed', 'processing', 'failed') then return json_build_object('status', 'locked', 'state', v.status); end if;
  if p_courier_id is not null and not exists (select 1 from couriers where id = p_courier_id and active) then
    return json_build_object('status', 'invalid', 'field', 'courier');
  end if;
  if p_method_id is not null and not exists (select 1 from delivery_methods where id = p_method_id and archived_at is null) then
    return json_build_object('status', 'invalid', 'field', 'method');
  end if;
  update deliveries set
    courier_id = coalesce(p_courier_id, courier_id), method_id = coalesce(p_method_id, method_id),
    scheduled_for = coalesce(p_scheduled_for, scheduled_for),
    fee_charged = coalesce(p_fee, fee_charged),
    courier_cost = coalesce(p_courier_cost, case when p_courier_id is not null then (select pay_per_run from couriers where id = p_courier_id) end, courier_cost),
    note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 500), ''), note)
  where id = p_id;
  perform hq_delivery_log(p_id, 'edited', 'assignment changed');
  return json_build_object('status', 'ok');
end $$;

-- Move a delivery along. Couriers (staff linked to a courier) can do out_for_delivery / delivered / failed on their own runs.
--   delivered: p_collected = what they collected (default: the full amount), p_collected_method = how (Cash, InstaPay…)
create or replace function public.hq_delivery_set_status(
  p_id bigint, p_status text, p_note text default null, p_proof_path text default null,
  p_collected numeric default null, p_collected_method int default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v deliveries%rowtype; v_admin boolean := hq_is_admin(); v_ok boolean; r json; v_lines jsonb;
        v_due numeric; v_method int; v_inc bigint; v_exp bigint; v_code text;
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  select * into v from deliveries where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if not hq_can_delivery(p_id) then return json_build_object('status', 'forbidden'); end if;
  if not v_admin and p_status not in ('out_for_delivery', 'delivered', 'failed') then
    return json_build_object('status', 'forbidden');
  end if;

  v_ok := case v.status
    when 'confirmed'        then p_status in ('processing', 'cancelled')
    when 'processing'       then p_status in ('out_for_delivery', 'confirmed', 'cancelled')
    when 'out_for_delivery' then p_status in ('delivered', 'failed')
    when 'failed'           then p_status in ('out_for_delivery', 'returned')
    else false end;
  if not coalesce(v_ok, false) then
    return json_build_object('status', 'bad_move', 'from', v.status, 'to', p_status);
  end if;
  if p_status in ('failed', 'cancelled', 'returned') and char_length(btrim(coalesce(p_note, ''))) < 2 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;

  if p_status = 'delivered' then
    select coalesce(sum(qty * unit_price), 0) into v_due from delivery_lines where delivery_id = p_id;
    v_due := v_due + v.fee_charged;
    -- where the money sits: prepaid → the method they paid with; COD cash → courier holds it; COD InstaPay/wallet → that method
    v_method := case when v.payment_timing = 'prepaid' then v.pay_method_id
                     when p_collected_method is null or p_collected_method = (select id from payment_methods where lower(name) = 'cash')
                          then hq_cod_method()
                     else p_collected_method end;
    if v_method is null or not exists (select 1 from payment_methods where id = v_method) then
      return json_build_object('status', 'invalid', 'field', 'collected_method');
    end if;
    select jsonb_agg(jsonb_build_object('item_id', item_id, 'qty', qty, 'price', unit_price)) into v_lines
      from delivery_lines where delivery_id = p_id;
    select code into v_code from promo_codes where code = v.promo_code and claimed_at is not null and redeemed_at is null;
    perform set_config('hq.delivery_sell', p_id::text, true);
    r := hq_sell('sold', v_lines, v.source_id, null, v_method, v_code, '{}', 'Delivery ' || v.ref, v.customer_name, v.phone, null);
    perform set_config('hq.delivery_sell', '', true);
    if r->>'status' <> 'ok' then return r; end if;
    if v.fee_charged > 0 then
      insert into other_income (amount, category_id, pay_method_id, note)
      values (v.fee_charged, hq_category('income', 'Delivery fees'), v_method, 'Delivery fee ' || v.ref) returning id into v_inc;
    end if;
    -- courier pay: paid now only for non-in-house methods (in-house couriers are paid at settlement)
    if v.courier_cost > 0 and (select kind from delivery_methods where id = v.method_id) <> 'in_house' then
      insert into expenses (amount, category_id, pay_method_id, note)
      values (v.courier_cost, hq_category('expense', 'Delivery'),
              coalesce((select id from payment_methods where lower(name) = 'cash'), v_method), 'Delivery cost ' || v.ref)
      returning id into v_exp;
    end if;
    update deliveries set status = 'delivered', order_id = (r->>'order_id')::bigint, delivered_at = now(), closed_at = now(),
           collected = coalesce(p_collected, case when v.payment_timing = 'cod' then v_due else 0 end),
           collected_method_id = v_method, fee_income_id = v_inc, cost_expense_id = v_exp
     where id = p_id;
    if v.preorder_id is not null then
      update preorders set status = 'fulfilled', order_id = (r->>'order_id')::bigint, handled_by = auth.uid() where id = v.preorder_id;
    end if;
  else
    update deliveries set status = p_status,
           attempts = attempts + case when p_status = 'out_for_delivery' then 1 else 0 end,
           last_fail_reason = case when p_status = 'failed' then left(btrim(p_note), 200) else last_fail_reason end,
           closed_at = case when p_status in ('returned', 'cancelled') then now() end
     where id = p_id;
    if p_status in ('returned', 'cancelled') and v.preorder_id is not null then
      update preorders set status = 'cancelled', cancel_reason = left('Delivery ' || p_status || ': ' || btrim(p_note), 200)
       where id = v.preorder_id and status <> 'fulfilled';
    end if;
  end if;
  perform hq_delivery_log(p_id, p_status, p_note, p_proof_path);
  return json_build_object('status', 'ok', 'state', p_status, 'order_id', r->>'order_id');
end $$;

-- Courier hands over cash. Takes every delivered COD-cash run of that courier not settled yet.
create or replace function public.hq_courier_settle(
  p_courier_id int, p_handed numeric, p_to_method_id int, p_fee_kept numeric default 0, p_note text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v_held numeric; v_id bigint; v_exp bigint; v_n int;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if not exists (select 1 from couriers where id = p_courier_id) then return json_build_object('status', 'not_found'); end if;
  if p_to_method_id = hq_cod_method() or not exists (select 1 from payment_methods where id = p_to_method_id and archived_at is null) then
    return json_build_object('status', 'invalid', 'field', 'to_method');
  end if;
  select coalesce(sum(collected), 0), count(*) into v_held, v_n from deliveries
   where courier_id = p_courier_id and status = 'delivered' and collected_method_id = hq_cod_method() and settlement_id is null;
  if v_n = 0 then return json_build_object('status', 'nothing_to_settle'); end if;
  if coalesce(p_handed, -1) < 0 or coalesce(p_fee_kept, 0) < 0 then return json_build_object('status', 'invalid', 'field', 'amount'); end if;
  if coalesce(p_fee_kept, 0) > 0 then
    insert into expenses (amount, category_id, pay_method_id, note)
    values (p_fee_kept, hq_category('expense', 'Delivery'), hq_cod_method(),
            'Courier pay kept from COD (' || (select name from couriers where id = p_courier_id) || ')')
    returning id into v_exp;
  end if;
  insert into courier_settlements (courier_id, handed, fee_kept, to_method_id, expense_id, note)
  values (p_courier_id, round(p_handed, 2), round(coalesce(p_fee_kept, 0), 2), p_to_method_id, v_exp, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  update deliveries set settlement_id = v_id
   where courier_id = p_courier_id and status = 'delivered' and collected_method_id = hq_cod_method() and settlement_id is null;
  return json_build_object('status', 'ok', 'settlement_id', v_id, 'runs', v_n, 'held', v_held,
                           'difference', round(p_handed + coalesce(p_fee_kept, 0) - v_held, 2));
end $$;

-- ---------------------------------------------------------------------
-- 7) HQ: lists + dashboard
-- ---------------------------------------------------------------------
create or replace function public.hq_deliveries(p_status text default null, p_from date default null, p_to date default null,
                                                p_limit int default 500) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := hq_is_admin();
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  return json_build_object('status', 'ok', 'deliveries', coalesce((
    select json_agg(x order by x.sort_key, x.created_at desc) from (
      select d.id, d.ref, d.status, d.customer_name, d.phone, d.address, d.landmark, d.maps_url, d.preferred_slot,
             z.governorate, z.name as zone, m.name as method, m.kind as method_kind, c.name as courier, d.courier_id,
             d.scheduled_for, d.payment_timing, pm.name as pay_method, d.fee_charged,
             case when v_admin then d.courier_cost end as courier_cost,
             d.attempts, d.last_fail_reason, d.collected, cm.name as collected_method, d.settlement_id,
             d.order_id, d.note, d.created_at, d.delivered_at,
             (select coalesce(sum(qty * unit_price), 0) from delivery_lines where delivery_id = d.id) + d.fee_charged as to_collect,
             (select json_agg(json_build_object('item_id', l.item_id, 'item', i.name, 'color', i.color, 'qty', l.qty, 'price', l.unit_price) order by l.id)
                from delivery_lines l join inventory_items i on i.id = l.item_id where l.delivery_id = d.id) as lines,
             (select json_agg(json_build_object('status', e.status, 'note', e.note, 'proof', e.proof_path, 'at', e.created_at,
                                                'by', (select display_name from profiles where id = e.by_user)) order by e.created_at)
                from delivery_events e where e.delivery_id = d.id) as timeline,
             case d.status when 'failed' then 0 when 'out_for_delivery' then 1 when 'processing' then 2 when 'confirmed' then 3 else 4 end as sort_key
      from deliveries d
      left join delivery_zones z on z.id = d.zone_id
      join delivery_methods m on m.id = d.method_id
      left join couriers c on c.id = d.courier_id
      left join payment_methods pm on pm.id = d.pay_method_id
      left join payment_methods cm on cm.id = d.collected_method_id
      where (v_admin or c.profile_id = auth.uid())
        and (p_status is null or d.status = p_status)
        and (p_from is null or (d.created_at at time zone 'Africa/Cairo')::date >= p_from)
        and (p_to is null or (d.created_at at time zone 'Africa/Cairo')::date <= p_to)
      order by d.created_at desc limit greatest(1, least(coalesce(p_limit, 500), 2000))) x), '[]'::json));
end $$;

create or replace function public.hq_delivery_dashboard(p_from date default null, p_to date default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_from date := coalesce(p_from, (now() at time zone 'Africa/Cairo')::date - 29);
        v_to date := coalesce(p_to, (now() at time zone 'Africa/Cairo')::date);
        v_cod int := hq_cod_method(); r record;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  -- lazy alerts: couriers holding cash too long, deliveries stuck
  for r in select c.id, c.name, sum(d.collected) held, min(d.delivered_at) oldest
             from deliveries d join couriers c on c.id = d.courier_id
            where d.status = 'delivered' and d.collected_method_id = v_cod and d.settlement_id is null
            group by c.id, c.name loop
    if r.held > coalesce(nullif(shop_setting('delivery_cash_alert_egp'), '')::numeric, 1500)
       and r.oldest < now() - make_interval(hours => coalesce(nullif(shop_setting('delivery_cash_alert_hrs'), '')::int, 24)) then
      perform hq_notify('courier_cash', 'warning', r.name || ' is holding ' || hq_egp(r.held),
                        'Collected on deliveries and not handed over yet.', 'delivery/cash', 'admins', 'courier_cash:' || r.id);
    end if;
  end loop;
  for r in select id, ref from deliveries where status in ('confirmed', 'processing')
                                     and coalesce(updated_at, created_at) < now() - interval '48 hours' loop
    perform hq_notify('delivery_stuck', 'info', r.ref || ' has not moved for 2 days', null, 'delivery/' || r.id, 'admins', 'stuck:' || r.id);
  end loop;

  return json_build_object('status', 'ok', 'from', v_from, 'to', v_to,
    'open', (select json_object_agg(status, n) from (select status, count(*) n from deliveries
              where status in ('confirmed', 'processing', 'out_for_delivery', 'failed') group by status) x),
    'today', (select count(*) from deliveries where status in ('confirmed', 'processing', 'out_for_delivery')
               and scheduled_for = (now() at time zone 'Africa/Cairo')::date),
    'period', (select json_build_object(
                 'created', count(*),
                 'delivered', count(*) filter (where status = 'delivered'),
                 'returned', count(*) filter (where status = 'returned'),
                 'cancelled', count(*) filter (where status = 'cancelled'),
                 'success_rate', round(100.0 * count(*) filter (where status = 'delivered')
                                       / nullif(count(*) filter (where status in ('delivered', 'returned')), 0), 1),
                 'first_try_rate', round(100.0 * count(*) filter (where status = 'delivered' and attempts <= 1)
                                         / nullif(count(*) filter (where status = 'delivered'), 0), 1),
                 'avg_hours_to_deliver', round(avg(extract(epoch from delivered_at - created_at) / 3600)
                                               filter (where status = 'delivered')::numeric, 1),
                 'fees_charged', coalesce(sum(fee_charged) filter (where status = 'delivered'), 0),
                 'courier_cost', coalesce(sum(courier_cost) filter (where status = 'delivered'), 0))
               from deliveries where (created_at at time zone 'Africa/Cairo')::date between v_from and v_to),
    'by_zone', (select coalesce(json_agg(json_build_object('zone', z.name, 'governorate', z.governorate, 'n', n) order by n desc), '[]'::json)
                from (select zone_id, count(*) n from deliveries where (created_at at time zone 'Africa/Cairo')::date between v_from and v_to
                       group by zone_id) d join delivery_zones z on z.id = d.zone_id),
    'cash_with_couriers', (select coalesce(json_agg(json_build_object('courier_id', c.id, 'courier', c.name, 'runs', n, 'held', held,
                                                                      'since', oldest) order by held desc), '[]'::json)
                           from (select courier_id, count(*) n, sum(collected) held, min(delivered_at) oldest from deliveries
                                  where status = 'delivered' and collected_method_id = v_cod and settlement_id is null group by courier_id) x
                           join couriers c on c.id = x.courier_id),
    'reserved', (select coalesce(json_agg(json_build_object('item', i.name, 'color', i.color, 'reserved', hq_stock_reserved(i.id),
                                                            'left', hq_stock_left(i.id), 'available', hq_stock_available(i.id)) order by i.sort), '[]'::json)
                 from inventory_items i where i.archived_at is null and hq_stock_reserved(i.id) > 0),
    'returns_open', (select count(*) from return_requests where status in ('requested', 'approved', 'received')));
end $$;

-- ---------------------------------------------------------------------
-- 8) HQ: returns
-- ---------------------------------------------------------------------
create or replace function public.hq_returns(p_status text default null) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  return json_build_object('status', 'ok', 'returns', coalesce((
    select json_agg(json_build_object('id', r.id, 'ref', r.ref, 'preorder_ref', r.preorder_ref, 'customer', r.customer_name,
             'phone', r.phone, 'item', i.name, 'item_id', r.item_id, 'qty', r.qty, 'reason', r.reason,
             'description', r.description, 'photos', r.photo_paths, 'status', r.status, 'resolution', r.resolution,
             'refund_amount', r.refund_amount, 'admin_note', r.admin_note, 'order_id', r.order_id,
             'created_at', r.created_at, 'updated_at', r.updated_at) order by r.created_at desc)
    from return_requests r left join inventory_items i on i.id = r.item_id
    where p_status is null or r.status = p_status), '[]'::json));
end $$;

-- requested → approved / rejected → received → resolved
--   resolved needs p_resolution: 'replacement' (a free cap goes out, booked as kept), 'refund' (expense "Refunds"), 'repair'
--   p_back_to_stock: true only when the returned cap is sellable again (change of mind, unused)
create or replace function public.hq_return_update(
  p_id bigint, p_status text, p_note text default null, p_resolution text default null,
  p_refund_amount numeric default null, p_refund_method int default null, p_back_to_stock boolean default false
) returns json
language plpgsql security definer set search_path = public as $$
declare v return_requests%rowtype; v_ok boolean; r json; v_exp bigint; v_adj bigint; v_repl bigint;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  select * into v from return_requests where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  v_ok := case v.status when 'requested' then p_status in ('approved', 'rejected')
                        when 'approved'  then p_status in ('received', 'resolved', 'rejected')
                        when 'received'  then p_status = 'resolved' else false end;
  if not coalesce(v_ok, false) then return json_build_object('status', 'bad_move', 'from', v.status, 'to', p_status); end if;
  if p_status = 'rejected' and char_length(btrim(coalesce(p_note, ''))) < 2 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  if p_status = 'resolved' then
    if coalesce(p_resolution, '') not in ('replacement', 'refund', 'repair') then
      return json_build_object('status', 'invalid', 'field', 'resolution');
    end if;
    if p_resolution = 'refund' then
      if coalesce(p_refund_amount, 0) <= 0 or not exists (select 1 from payment_methods where id = p_refund_method and archived_at is null) then
        return json_build_object('status', 'invalid', 'field', 'refund');
      end if;
      insert into expenses (amount, category_id, pay_method_id, note)
      values (round(p_refund_amount, 2), hq_category('expense', 'Refunds'), p_refund_method, 'Refund ' || v.ref)
      returning id into v_exp;
    elsif p_resolution = 'replacement' then
      if v.item_id is null then return json_build_object('status', 'invalid', 'field', 'item'); end if;
      r := hq_sell('kept', jsonb_build_array(jsonb_build_object('item_id', v.item_id, 'qty', v.qty)), null, null, null, null, '{}',
                   'Replacement ' || v.ref || ' (' || v.reason || ')', v.customer_name, v.phone, null);
      if r->>'status' <> 'ok' then return r; end if;
      v_repl := (r->>'order_id')::bigint;
    end if;
    if p_back_to_stock and v.item_id is not null then
      insert into stock_adjustments (item_id, qty, cost_per_piece, reason, note)
      values (v.item_id, v.qty, coalesce((select cost_per_piece from inventory_items where id = v.item_id), 0),
              'returned by customer', v.ref)
      returning id into v_adj;
    end if;
  end if;
  update return_requests set status = p_status, handled_by = auth.uid(),
         admin_note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 500), ''), admin_note),
         resolution = coalesce(p_resolution, resolution), refund_amount = coalesce(round(p_refund_amount, 2), refund_amount),
         refund_expense_id = coalesce(v_exp, refund_expense_id), replacement_order_id = coalesce(v_repl, replacement_order_id),
         restock_adjust_id = coalesce(v_adj, restock_adjust_id)
   where id = p_id;
  return json_build_object('status', 'ok');
end $$;

create or replace function public.hq_return_add_photo(p_id bigint, p_path text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  update return_requests set photo_paths = array_append(photo_paths, left(btrim(p_path), 300)) where id = p_id;
  return json_build_object('status', case when found then 'ok' else 'not_found' end);
end $$;

-- ---------------------------------------------------------------------
-- 9) Notifications
-- ---------------------------------------------------------------------
create or replace function public.hq_n_deliveries() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'failed' then
      perform hq_notify('delivery_failed', 'warning', new.ref || ' delivery failed', new.last_fail_reason,
                        'delivery/' || new.id, 'admins', null);
    elsif new.status = 'returned' then
      perform hq_notify('delivery_returned', 'warning', new.ref || ' came back to us', 'Caps are free to sell again.',
                        'delivery/' || new.id, 'admins', null);
    elsif new.status = 'delivered' then
      perform hq_notify('delivery_done', 'info', new.ref || ' delivered 🛵',
                        'Collected ' || hq_egp(coalesce(new.collected, 0)), 'delivery/' || new.id, 'admins', null);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists hq_n_deliveries on public.deliveries;
create trigger hq_n_deliveries after update on public.deliveries for each row execute function public.hq_n_deliveries();

create or replace function public.hq_n_returns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform hq_notify('return_new', case when new.reason = 'production_defect' then 'warning' else 'info' end,
                    'Return request ' || new.ref || ': ' || replace(new.reason, '_', ' '),
                    left(new.description, 140), 'returns/' || new.id, 'admins', null);
  return null;
end $$;
drop trigger if exists hq_n_returns on public.return_requests;
create trigger hq_n_returns after insert on public.return_requests for each row execute function public.hq_n_returns();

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

-- ---------------------------------------------------------------------
-- 10) Security: RLS on, no table access for the public key; RPCs only
-- ---------------------------------------------------------------------
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['delivery_zones', 'delivery_methods', 'couriers', 'deliveries', 'delivery_lines',
                           'delivery_events', 'courier_settlements', 'return_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists hq_admin_select on public.%I', t);
    execute format('create policy hq_admin_select on public.%I for select to authenticated using (public.hq_is_admin())', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in (
              'hq_cod_method', 'hq_category', 'hq_stock_reserved', 'hq_stock_available', 'hq_reserve_guard', 'hq_delivery_fee',
              'hq_delivery_log', 'hq_can_delivery', 'hq_expected_balance', 'shop_delivery_options', 'preorder_submit_v2',
              'preorder_track_v2', 'return_request_submit', 'hq_delivery_from_preorder', 'hq_delivery_create',
              'hq_delivery_assign', 'hq_delivery_set_status', 'hq_courier_settle', 'hq_deliveries', 'hq_delivery_dashboard',
              'hq_returns', 'hq_return_update', 'hq_return_add_photo', 'hq_n_deliveries', 'hq_n_returns',
              'hq_reserved_caps', 'hq_delivery_refs', 'hq_delivery_save') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- website (public key)
grant execute on function public.shop_delivery_options() to anon, authenticated;
grant execute on function public.preorder_submit_v2(text, text, text, jsonb, text, text, text, text, int, text, text, text, text, text) to anon, authenticated;
grant execute on function public.preorder_track_v2(text, text) to anon, authenticated;
grant execute on function public.return_request_submit(text, text, text, text, int, int, text) to anon, authenticated;
-- HQ (each function checks admin / courier itself)
grant execute on function public.hq_stock_available(int) to authenticated;
grant execute on function public.hq_delivery_from_preorder(bigint, int, int, date, int, text, int, jsonb, text, int, text) to authenticated;
grant execute on function public.hq_delivery_create(text, text, int, text, jsonb, int, int, text, text, text, int, date, int, text, int, text) to authenticated;
grant execute on function public.hq_delivery_assign(bigint, int, int, date, int, int, text) to authenticated;
grant execute on function public.hq_delivery_set_status(bigint, text, text, text, numeric, int) to authenticated;
grant execute on function public.hq_courier_settle(int, numeric, int, numeric, text) to authenticated;
grant execute on function public.hq_deliveries(text, date, date, int) to authenticated;
grant execute on function public.hq_delivery_dashboard(date, date) to authenticated;
grant execute on function public.hq_returns(text) to authenticated;
grant execute on function public.hq_return_update(bigint, text, text, text, numeric, int, boolean) to authenticated;
grant execute on function public.hq_return_add_photo(bigint, text) to authenticated;
grant execute on function public.hq_reserved_caps() to authenticated;
grant execute on function public.hq_delivery_refs() to authenticated;
grant execute on function public.hq_delivery_save(text, int, jsonb) to authenticated;
-- hq_preorders keeps its grant from 20 (same arguments)
-- hq_expected_balance stays admin-internal (no grant), same as before

-- realtime: the delivery board updates live
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.deliveries; exception when duplicate_object then null; end;
  end if;
end $$;

select 'delivery installed' as status,
       (select count(*) from delivery_zones) as zones,
       (select count(*) from delivery_methods) as methods,
       (select value from app_settings where key = 'delivery_fee_mode') as fee_mode;
