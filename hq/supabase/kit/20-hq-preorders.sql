-- =====================================================================
-- cap'S,hit HQ: 20 PRE-ORDERS  (run after 10-hq-install.sql; staging first)
--
-- Website: people fill a cart (caps + qty), add name, phone, Instagram
-- (optional), a game promo code (optional) and send a pre-order.
-- HQ: admins see every pre-order, move it new → contacted → confirmed →
-- fulfilled (or cancelled). At pickup, staff look it up by its PO- code
-- and turn it into a real sale in one step.
--
-- ADD-ONLY: new tables + new empty columns. No existing row changes.
-- Safe to re-run.
-- =====================================================================

do $$ begin
  if to_regprocedure('public.hq_sell(text,jsonb,integer,integer,integer,text,integer[],text,text,text,bigint)') is null then
    raise exception 'Run 10-hq-install.sql first. Nothing changed.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1) What the website shows per cap
-- ---------------------------------------------------------------------
alter table public.inventory_items add column if not exists shop_status text not null default 'live';
alter table public.inventory_items add column if not exists description text;
alter table public.inventory_items add column if not exists compare_at_price int check (compare_at_price is null or compare_at_price >= 0);  -- "was" price, shown crossed out

-- Launch sale: caps are 400 EGP, down 50% from 800 (fills the new empty column only)
update public.inventory_items set compare_at_price = 800
 where compare_at_price is null and price = 400 and shop_status = 'live';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'inventory_items_shop_status_chk') then
    alter table public.inventory_items add constraint inventory_items_shop_status_chk
      check (shop_status in ('live', 'coming_soon', 'hidden'));
  end if;
end $$;

-- Shop settings (change any time in SQL or from HQ Settings later)
insert into public.app_settings (key, value) values
  ('preorders_open', 'true'),     -- 'false' closes the checkout on the website
  ('promo_pct',      '0'),        -- % off for a game code; 0 = "discount confirmed when we call you"
  ('xmas_drop_date', '')          -- e.g. '2026-12-24' shows a countdown on the website; empty = "coming soon"
on conflict (key) do nothing;

-- The Xmas cap, shown as "coming soon" (reservable, price TBA). No stock yet.
insert into public.inventory_items (name, start_qty, price, sort, color, shop_status, description)
select 'Xmas Edition', 0, 400, 99, '#B23A3A', 'coming_soon', 'Limited Xmas drop. Reserve yours, price confirmed at launch.'
where not exists (select 1 from public.inventory_items where lower(name) like 'xmas%');

-- ---------------------------------------------------------------------
-- 2) Pre-orders
-- ---------------------------------------------------------------------
create table if not exists public.preorders (
  id           bigserial primary key,
  ref          text not null unique,                          -- PO-7KQ2M, shown to the customer
  name         text not null check (char_length(name) between 2 and 80),
  phone        text not null check (char_length(phone) between 10 and 15),
  instagram    text check (char_length(instagram) <= 60),
  promo_code   text,
  note         text check (char_length(note) <= 500),
  status       text not null default 'new'
               check (status in ('new', 'contacted', 'confirmed', 'fulfilled', 'cancelled')),
  channel      text not null default 'website',
  cancel_reason text check (char_length(cancel_reason) <= 200),
  order_id     bigint references public.orders(id),           -- the real sale, once fulfilled
  handled_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz
);
create index if not exists preorders_status_idx on public.preorders (status, created_at desc);
create index if not exists preorders_phone_idx  on public.preorders (phone, created_at desc);

create table if not exists public.preorder_lines (
  id          bigserial primary key,
  preorder_id bigint not null references public.preorders(id),
  item_id     int    not null references public.inventory_items(id),
  qty         int    not null check (qty between 1 and 20),
  unit_price  int    check (unit_price >= 0)                   -- null = price TBA (coming-soon cap)
);
create index if not exists preorder_lines_po_idx on public.preorder_lines (preorder_id);

create or replace function public.preorder_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists preorder_touch on public.preorders;
create trigger preorder_touch before update on public.preorders for each row execute function public.preorder_touch();

-- every change lands in the activity log, like the rest of HQ
drop trigger if exists hq_audit on public.preorders;
create trigger hq_audit after insert or update or delete on public.preorders for each row execute function public.hq_audit();
drop trigger if exists hq_audit on public.preorder_lines;
create trigger hq_audit after insert or update or delete on public.preorder_lines for each row execute function public.hq_audit();

-- ---------------------------------------------------------------------
-- 3) Helpers
-- ---------------------------------------------------------------------
create or replace function public.shop_norm_phone(p text) returns text
language sql immutable as $$
  select case
    when d like '0020%' then substr(d, 3)
    when d like '20%' and length(d) = 12 then '0' || substr(d, 3)
    else d end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') d) x;
$$;

create or replace function public.shop_norm_code(p text) returns text
language sql immutable as $$
  select case when c = '' then null when c ~ '^HIT-' then c else 'HIT-' || c end
  from (select upper(regexp_replace(coalesce(p, ''), '\s', '', 'g')) c) x;
$$;

create or replace function public.shop_setting(p_key text) returns text
language sql stable security definer set search_path = public as $$
  select value from app_settings where key = p_key;
$$;

-- is a game code usable for a NEW pre-order? (won, not used, not on another open pre-order)
create or replace function public.shop_promo_state(p_code text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when c.code is null or c.claimed_at is null then 'not_found'
    when c.redeemed_at is not null then 'used'
    when exists (select 1 from preorders p where p.promo_code = c.code and p.status not in ('cancelled', 'fulfilled')) then 'reserved'
    else 'valid' end
  from (select shop_norm_code(p_code) as k) q
  left join promo_codes c on c.code = q.k;
$$;

-- ---------------------------------------------------------------------
-- 4) PUBLIC (website, public key)
-- ---------------------------------------------------------------------
-- Caps for the shop. Never exposes stock counts, costs or anything private.
create or replace function public.shop_catalog() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'status', 'ok',
    'preorders_open', coalesce(shop_setting('preorders_open'), 'true') = 'true',
    'promo_pct', coalesce(nullif(shop_setting('promo_pct'), '')::int, 0),
    'xmas_drop_date', nullif(shop_setting('xmas_drop_date'), ''),
    'items', coalesce((
      select json_agg(json_build_object(
               'id', i.id, 'name', i.name, 'color', i.color, 'photo_url', i.photo_url,
               'price', case when i.shop_status = 'coming_soon' then null else i.price end,
               'compare_at_price', case when i.shop_status = 'coming_soon' or i.compare_at_price <= i.price then null else i.compare_at_price end,
               'status', i.shop_status, 'description', i.description)
             order by i.sort, i.id)
      from inventory_items i
      where i.archived_at is null and i.shop_status in ('live', 'coming_soon')), '[]'::json));
$$;

create or replace function public.shop_check_promo(p_code text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('status', shop_promo_state(p_code), 'code', shop_norm_code(p_code),
                           'promo_pct', coalesce(nullif(shop_setting('promo_pct'), '')::int, 0));
$$;

-- Send a pre-order. p_lines = [{"item_id":1,"qty":2}, ...]   p_hp = honeypot (must be empty)
create or replace function public.preorder_submit(
  p_name text, p_phone text, p_instagram text, p_lines jsonb,
  p_promo_code text default null, p_note text default null, p_hp text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := shop_norm_phone(p_phone);
  v_code  text := shop_norm_code(p_promo_code);
  v_pct   int  := coalesce(nullif(shop_setting('promo_pct'), '')::int, 0);
  v_ref   text; v_id bigint; v_state text; v_total numeric; v_tba boolean;
begin
  if coalesce(shop_setting('preorders_open'), 'true') <> 'true' then
    return json_build_object('status', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then                       -- a bot filled the hidden field
    return json_build_object('status', 'ok', 'ref', 'PO-' || upper(substr(md5(random()::text), 1, 5)));
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then
    return json_build_object('status', 'invalid', 'field', 'name');
  end if;
  if length(v_phone) not between 10 and 15 then
    return json_build_object('status', 'invalid', 'field', 'phone');
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 10
     or exists (select 1 from jsonb_array_elements(p_lines) l
                left join inventory_items i on i.id = (l->>'item_id')::int
                where i.id is null or i.archived_at is not null or i.shop_status not in ('live', 'coming_soon')
                   or coalesce((l->>'qty')::int, 0) not between 1 and 20)
     or (select sum((l->>'qty')::int) from jsonb_array_elements(p_lines) l) > 20 then
    return json_build_object('status', 'invalid', 'field', 'cart');
  end if;
  -- anti-spam: 3 pre-orders per phone per 24 h, 300 per hour overall
  if (select count(*) from preorders where phone = v_phone and created_at > now() - interval '24 hours') >= 3 then
    return json_build_object('status', 'too_many');
  end if;
  if (select count(*) from preorders where created_at > now() - interval '1 hour') >= 300 then
    return json_build_object('status', 'busy');
  end if;
  if v_code is not null then
    perform 1 from promo_codes where code = v_code for update;      -- one pre-order per code, even if two submit at once
    v_state := shop_promo_state(v_code);
    if v_state <> 'valid' then return json_build_object('status', 'promo_' || v_state); end if;
  end if;

  loop
    v_ref := 'PO-' || string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
             from generate_series(1, 5);
    exit when not exists (select 1 from preorders where ref = v_ref);
  end loop;

  insert into preorders (ref, name, phone, instagram, promo_code, note)
  values (v_ref, left(btrim(p_name), 80), v_phone,
          nullif(left(btrim(regexp_replace(coalesce(p_instagram, ''), '^@*', '@')), 60), '@'),
          v_code, nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  returning id into v_id;

  insert into preorder_lines (preorder_id, item_id, qty, unit_price)
  select v_id, i.id, sum((l->>'qty')::int),
         case when i.shop_status = 'coming_soon' then null
              else round(i.price * (100 - case when v_code is not null then v_pct else 0 end) / 100.0)::int end
  from jsonb_array_elements(p_lines) l join inventory_items i on i.id = (l->>'item_id')::int
  group by i.id, i.shop_status, i.price;

  select sum(qty * unit_price), bool_or(unit_price is null) into v_total, v_tba
  from preorder_lines where preorder_id = v_id;
  return json_build_object('status', 'ok', 'ref', v_ref, 'total', coalesce(v_total, 0), 'has_tba', v_tba,
                           'promo_applied', v_code is not null, 'promo_pct', case when v_code is not null then v_pct else 0 end);
end $$;

-- Customer checks their pre-order: needs the PO- code AND the phone it was sent with
create or replace function public.preorder_track(p_ref text, p_phone text) returns json
language sql stable security definer set search_path = public as $$
  select coalesce((
    select json_build_object('status', 'ok', 'ref', p.ref, 'state', p.status, 'created_at', p.created_at,
             'items', (select json_agg(json_build_object('name', i.name, 'qty', l.qty, 'unit_price', l.unit_price))
                       from preorder_lines l join inventory_items i on i.id = l.item_id where l.preorder_id = p.id))
    from preorders p
    where p.ref = upper(btrim(coalesce(p_ref, ''))) and p.phone = shop_norm_phone(p_phone)),
    json_build_object('status', 'not_found'));
$$;

-- ---------------------------------------------------------------------
-- 5) HQ
-- ---------------------------------------------------------------------
-- Admins: the pre-orders list (newest first) with lines and totals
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
               (select json_agg(json_build_object('item_id', l.item_id, 'item', i.name, 'color', i.color,
                                                  'qty', l.qty, 'unit_price', l.unit_price) order by l.id)
                  from preorder_lines l join inventory_items i on i.id = l.item_id where l.preorder_id = p.id) as lines,
               (select sum(l.qty * l.unit_price) from preorder_lines l where l.preorder_id = p.id) as total
        from preorders p left join profiles h on h.id = p.handled_by
        where p_status is null or p.status = p_status
        order by p.created_at desc limit greatest(1, least(coalesce(p_limit, 500), 2000))) x), '[]'::json));
end $$;

-- Admins: move a pre-order along (fulfilled only happens through hq_fulfill_preorder)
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
  if p_status = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) < 2 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  update preorders set status = p_status, handled_by = auth.uid(),
         cancel_reason = case when p_status = 'cancelled' then left(btrim(p_reason), 200) end
   where id = p_id;
  return json_build_object('status', 'ok');
end $$;

-- Staff + admins at the stand: find a pre-order by its PO- code (or phone)
create or replace function public.hq_preorder_lookup(p_query text) returns json
language plpgsql stable security definer set search_path = public as $$
declare q text := upper(btrim(coalesce(p_query, '')));
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  if char_length(q) < 5 then return json_build_object('status', 'invalid'); end if;
  return json_build_object('status', 'ok', 'results', coalesce((
    select json_agg(json_build_object(
             'id', p.id, 'ref', p.ref, 'name', p.name, 'phone', p.phone, 'instagram', p.instagram,
             'promo_code', p.promo_code, 'note', p.note, 'status', p.status, 'created_at', p.created_at,
             'lines', (select json_agg(json_build_object('item_id', l.item_id, 'item', i.name, 'color', i.color,
                                                         'qty', l.qty, 'unit_price', l.unit_price,
                                                         'left', hq_stock_left(l.item_id)) order by l.id)
                       from preorder_lines l join inventory_items i on i.id = l.item_id where l.preorder_id = p.id))
           order by p.created_at desc)
    from preorders p
    where (p.ref = q or (length(shop_norm_phone(q)) >= 10 and p.phone = shop_norm_phone(q)))
      and p.status in ('new', 'contacted', 'confirmed')), '[]'::json));
end $$;

-- Pickup / delivery: turn the pre-order into a real sale (stock, money, promo,
-- activity log: all through hq_sell). p_lines lets the cashier adjust prices
-- (e.g. set the Xmas price), qty, or swap a cap; same format as hq_sell.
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

-- ---------------------------------------------------------------------
-- 6) Security
-- ---------------------------------------------------------------------
alter table public.preorders      enable row level security;
alter table public.preorder_lines enable row level security;
revoke all on public.preorders, public.preorder_lines from anon, authenticated;
grant select on public.preorders, public.preorder_lines to authenticated;
drop policy if exists hq_admin_select on public.preorders;
drop policy if exists hq_admin_select on public.preorder_lines;
create policy hq_admin_select on public.preorders      for select to authenticated using (public.hq_is_admin());
create policy hq_admin_select on public.preorder_lines for select to authenticated using (public.hq_is_admin());

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'shop\_%' or p.proname like 'preorder\_%'
                                            or p.proname in ('hq_preorders', 'hq_preorder_set_status',
                                                             'hq_preorder_lookup', 'hq_fulfill_preorder')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- website (public key)
grant execute on function public.shop_catalog()                                         to anon, authenticated;
grant execute on function public.shop_check_promo(text)                                 to anon, authenticated;
grant execute on function public.preorder_submit(text, text, text, jsonb, text, text, text) to anon, authenticated;
grant execute on function public.preorder_track(text, text)                             to anon, authenticated;
-- HQ
grant execute on function public.hq_preorders(text, int)                    to authenticated;
grant execute on function public.hq_preorder_set_status(bigint, text, text) to authenticated;
grant execute on function public.hq_preorder_lookup(text)                   to authenticated;
grant execute on function public.hq_fulfill_preorder(bigint, jsonb, int, int, int, text) to authenticated;
grant usage, select on sequence public.preorders_id_seq, public.preorder_lines_id_seq to authenticated;

select 'pre-orders installed' as status,
       (select value from app_settings where key = 'preorders_open') as preorders_open,
       (select count(*) from inventory_items where shop_status = 'coming_soon') as coming_soon_caps;
