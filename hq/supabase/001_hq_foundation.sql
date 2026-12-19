-- ⛔ DON'T RUN THIS FILE. It is replaced by hq/supabase/kit/10-hq-install.sql (+ 14-hq-fixes.sql).
-- Running both creates the same tables in two different shapes.

-- =====================================================================================
-- cap'S,hit HQ: migration 001, foundation + Cashier v2 (PRD phases 1–2)
-- Run in Supabase → SQL Editor: on the STAGING project first, then on the live one.
--
-- Data safety (PRD rules):
--   • Only ADDS tables, empty columns, policies and functions. No existing row is changed or deleted.
--   • Old /inventory keeps working. Its "Undo" now voids instead of deleting, and it ignores voided sales.
--   • Safe to run again: everything is "if not exists" / "create or replace" / "on conflict do nothing".
-- =====================================================================================

-- ---------- 1. Members ----------
create table if not exists profiles (
  id                   uuid primary key references auth.users(id) on delete restrict,
  username             text not null unique check (username ~ '^[a-z0-9._-]{2,30}$'),
  display_name         text not null check (char_length(display_name) between 1 and 60),
  role                 text not null check (role in ('admin', 'staff')),
  titles               text[] not null default '{}',
  is_partner           boolean generated always as ('Partner' = any(titles)) stored,
  active               boolean not null default true,
  must_change_password boolean not null default true,
  created_at           timestamptz not null default now()
);

-- failed sign-ins per username (5 in a row → locked 15 min). Server-only (secret key).
create table if not exists login_attempts (
  username     text primary key,
  fails        int not null default 0,
  locked_until timestamptz
);

-- who is calling (null for anyone who isn't an active member)
create or replace function hq_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active
$$;
create or replace function hq_is_admin()  returns boolean language sql stable security definer set search_path = public as $$ select coalesce(hq_role() = 'admin', false) $$;
create or replace function hq_is_member() returns boolean language sql stable security definer set search_path = public as $$ select hq_role() is not null $$;

-- ---------- 2. Settings lists ----------
create table if not exists sources (
  id             serial primary key,
  name           text not null unique check (char_length(name) between 1 and 40),
  color          text not null default '#23427D' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  requires_event boolean not null default false,          -- "Event" source → event must be picked
  sort           int not null default 0,
  archived_at    timestamptz,
  created_at     timestamptz not null default now()
);
create table if not exists events (
  id          serial primary key,
  name        text not null unique check (char_length(name) between 1 and 80),
  starts_on   date,
  ends_on     date,
  location    text check (char_length(location) <= 120),
  status      text not null default 'upcoming' check (status in ('upcoming', 'active', 'done')),
  color       text not null default '#FCFC62' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index if not exists events_one_active on events ((true)) where status = 'active' and archived_at is null;
create table if not exists payment_methods (
  id              serial primary key,
  name            text not null unique check (char_length(name) between 1 and 40),
  color           text not null default '#A6CFD5' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  opening_balance numeric(12,2),                          -- set once at go-live (phase 3)
  sort            int not null default 0,
  archived_at     timestamptz,
  created_at      timestamptz not null default now()
);
create table if not exists tags (
  id          serial primary key,
  name        text not null unique check (char_length(name) between 1 and 40),
  color       text not null default '#070707' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  archived_at timestamptz,
  created_at  timestamptz not null default now()
);

insert into sources (name, color, requires_event, sort) values
  ('Event', '#23427D', true, 1), ('Online shop', '#2E8B57', false, 2),
  ('Instagram', '#C13584', false, 3), ('Special order', '#F49AC1', false, 4)
on conflict (name) do nothing;
insert into events (name, starts_on, ends_on, location, status) values
  ('MUST Winter Festival', '2026-12-13', '2026-12-15', 'MUST University', 'done')
on conflict (name) do nothing;
insert into payment_methods (name, color, sort) values
  ('Cash', '#2E8B57', 1), ('InstaPay', '#5B2C83', 2), ('Vodafone Cash', '#E60000', 3),
  ('Orange Cash', '#FF7900', 4), ('Visa', '#1A1F71', 5)
on conflict (name) do nothing;
insert into tags (name, color) values
  ('Repeat customer', '#23427D'), ('Influencer', '#C13584'), ('Bulk', '#6B7A3A'), ('Gift', '#F49AC1'),
  ('Sample', '#8A8D91'), ('Own use', '#7B4BB7')
on conflict (name) do nothing;

-- ---------- 3. Orders (one per basket or keep) + new columns on existing tables ----------
create table if not exists orders (
  id            bigserial primary key,
  kind          text not null check (kind in ('sale', 'keep')),
  source_id     int references sources(id),
  event_id      int references events(id),
  pay_method_id int references payment_methods(id),
  promo_code    text,
  staff_id      uuid references profiles(id),
  note          text check (char_length(note) <= 500),
  created_at    timestamptz not null default now(),
  voided_at     timestamptz,
  voided_by     uuid references profiles(id),
  void_reason   text check (char_length(void_reason) <= 200)
);
create index if not exists orders_staff_idx on orders(staff_id);
create index if not exists orders_created_idx on orders(created_at);

alter table inventory_moves add column if not exists order_id      bigint references orders(id);
alter table inventory_moves add column if not exists source_id     int references sources(id);
alter table inventory_moves add column if not exists event_id      int references events(id);
alter table inventory_moves add column if not exists pay_method_id int references payment_methods(id);
alter table inventory_moves add column if not exists promo_code    text;
alter table inventory_moves add column if not exists list_price    numeric(12,2);
alter table inventory_moves add column if not exists staff_id      uuid references profiles(id);
alter table inventory_moves add column if not exists voided_at     timestamptz;
alter table inventory_moves add column if not exists voided_by     uuid references profiles(id);
alter table inventory_moves add column if not exists void_reason   text;
create index if not exists inventory_moves_order_idx on inventory_moves(order_id);
create index if not exists inventory_moves_staff_idx on inventory_moves(staff_id);

alter table promo_codes add column if not exists redeemed_by uuid references profiles(id);
alter table promo_codes add column if not exists move_id     bigint references inventory_moves(id);

-- which tag sits on which sale / keep (later: expenses, income, leads)
create table if not exists taggings (
  tag_id       int not null references tags(id),
  target_table text not null check (target_table in ('orders', 'expenses', 'other_income', 'leads')),
  target_id    bigint not null,
  primary key (tag_id, target_table, target_id)
);

-- ---------- 4. Activity log (append-only, written by triggers) ----------
create table if not exists activity_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  actor      uuid,
  actor_name text,
  action     text not null,          -- insert | update | void | archive | unarchive | delete | sign_in | sign_in_failed | …
  area       text,                   -- table name, or 'auth'
  row_id     text,
  before     jsonb,
  after      jsonb,
  detail     text
);
create index if not exists activity_log_at_idx on activity_log(at desc);

create or replace function hq_log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  act text := lower(tg_op);
  who uuid := coalesce(auth.uid(), nullif(current_setting('hq.actor', true), '')::uuid);   -- member, or admin acting through the server
begin
  if tg_op = 'UPDATE' then
    if o = n then return new; end if;                                   -- nothing changed
    if o->>'voided_at' is null and n->>'voided_at' is not null then act := 'void';
    elsif o->>'archived_at' is null and n->>'archived_at' is not null then act := 'archive';
    elsif o->>'archived_at' is not null and n->>'archived_at' is null then act := 'unarchive';
    end if;
  end if;
  insert into activity_log (actor, actor_name, action, area, row_id, before, after)
  values (who,
          coalesce((select display_name from profiles where id = who),
                   case when coalesce(current_setting('request.jwt.claims', true), '') like '%"service_role"%'
                        then 'HQ server' else 'Staff PIN (old /inventory)' end),
          act, tg_table_name,
          coalesce(n->>'id', o->>'id', n->>'tag_id', o->>'tag_id'),
          o, n);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'sources', 'events', 'payment_methods', 'tags', 'taggings',
                           'orders', 'inventory_items', 'inventory_moves'] loop
    execute format('drop trigger if exists hq_log on %I', t);
    execute format('create trigger hq_log after insert or update or delete on %I
                    for each row execute function hq_log_change()', t);
  end loop;
end $$;

create or replace function hq_log_readonly() returns trigger language plpgsql as $$
begin raise exception 'activity_log is append-only'; end $$;
drop trigger if exists hq_log_readonly on activity_log;
create trigger hq_log_readonly before update or delete on activity_log
  for each row execute function hq_log_readonly();
drop trigger if exists hq_log_no_truncate on activity_log;
create trigger hq_log_no_truncate before truncate on activity_log
  for each statement execute function hq_log_readonly();

-- ---------- 5. Row-level security ----------
alter table profiles        enable row level security;
alter table login_attempts  enable row level security;
alter table sources         enable row level security;
alter table events          enable row level security;
alter table payment_methods enable row level security;
alter table tags            enable row level security;
alter table taggings        enable row level security;
alter table orders          enable row level security;
alter table activity_log    enable row level security;
-- inventory_items, inventory_moves, promo_codes already have RLS on

revoke all on profiles, login_attempts, sources, events, payment_methods, tags, taggings, orders,
              activity_log from anon, authenticated;
revoke all on login_attempts from authenticated;

grant select on profiles, sources, events, payment_methods, tags, taggings, orders, activity_log,
                inventory_items, inventory_moves to authenticated;
grant insert, update on sources, events, payment_methods, tags to authenticated;   -- admins only, by policy
grant usage on sequence sources_id_seq, events_id_seq, payment_methods_id_seq, tags_id_seq to authenticated;

drop policy if exists p_profiles_read on profiles;
create policy p_profiles_read on profiles for select to authenticated
  using (id = auth.uid() or hq_is_admin());

do $$
declare t text;
begin
  foreach t in array array['sources', 'events', 'payment_methods', 'tags'] loop
    execute format('drop policy if exists p_%1$s_read on %1$I', t);
    execute format('create policy p_%1$s_read on %1$I for select to authenticated using (hq_is_member())', t);
    execute format('drop policy if exists p_%1$s_add on %1$I', t);
    execute format('create policy p_%1$s_add on %1$I for insert to authenticated with check (hq_is_admin())', t);
    execute format('drop policy if exists p_%1$s_edit on %1$I', t);
    execute format('create policy p_%1$s_edit on %1$I for update to authenticated using (hq_is_admin()) with check (hq_is_admin())', t);
  end loop;
end $$;

drop policy if exists p_orders_read on orders;
create policy p_orders_read on orders for select to authenticated
  using (hq_is_admin() or (staff_id = auth.uid() and hq_is_member()));

drop policy if exists p_moves_read on inventory_moves;
create policy p_moves_read on inventory_moves for select to authenticated
  using (hq_is_admin() or (staff_id = auth.uid() and hq_is_member()));

drop policy if exists p_items_read on inventory_items;
create policy p_items_read on inventory_items for select to authenticated using (hq_is_member());

drop policy if exists p_taggings_read on taggings;
create policy p_taggings_read on taggings for select to authenticated
  using (hq_is_admin() or (target_table = 'orders' and exists (
           select 1 from orders o where o.id = target_id and o.staff_id = auth.uid())));

drop policy if exists p_log_read on activity_log;
create policy p_log_read on activity_log for select to authenticated using (hq_is_admin());

-- ---------- 6. Cashier functions ----------
-- stock per cap (everyone signed in); money columns only for admins
create or replace function hq_stock()
returns json language plpgsql stable security definer set search_path = public as $$
declare adm boolean := hq_is_admin();
begin
  if not hq_is_member() then return json_build_object('status', 'not_member'); end if;
  return json_build_object('status', 'ok', 'items', coalesce((
    select json_agg(x order by x.sort, x.id) from (
      select i.id, i.name, i.color, i.price, i.sort, i.start_qty,
             coalesce(sum(m.qty) filter (where m.kind = 'sold'), 0) as sold,
             coalesce(sum(m.qty) filter (where m.kind = 'kept'), 0) as kept,
             i.start_qty - coalesce(sum(m.qty), 0)                  as "left",
             case when adm then coalesce(sum(m.qty * m.price) filter (where m.kind = 'sold'), 0) end as revenue
      from inventory_items i
      left join inventory_moves m on m.item_id = i.id and m.voided_at is null
      group by i.id) x), '[]'::json));
end $$;

-- check a game code before selling
create or replace function hq_check_promo(p_code text)
returns json language plpgsql stable security definer set search_path = public as $$
declare c promo_codes; k text := upper(btrim(coalesce(p_code, '')));
begin
  if not hq_is_member() then return json_build_object('status', 'not_member'); end if;
  select * into c from promo_codes where code = k;
  if not found then return json_build_object('status', 'unknown'); end if;
  if c.claimed_at is null then return json_build_object('status', 'unclaimed'); end if;
  if c.redeemed_at is not null then
    return json_build_object('status', 'used', 'redeemed_at', c.redeemed_at, 'name', c.name);
  end if;
  return json_build_object('status', 'ok', 'code', c.code, 'name', c.name, 'phone', c.phone,
                           'instagram', c.instagram, 'claimed_at', c.claimed_at);
end $$;

-- sell a basket: p_lines = [{"item": 1, "qty": 2, "price": 400}, …]
create or replace function hq_sell(p_lines jsonb, p_source int, p_event int, p_pay int,
                                   p_promo text, p_tags int[], p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  src sources; ord bigint; first_move bigint; mid bigint;
  k text := nullif(upper(btrim(coalesce(p_promo, ''))), '');
  c promo_codes; ln jsonb; it inventory_items; used int; need record;
begin
  if not hq_is_member() then return json_build_object('status', 'not_member'); end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 20 then
    return json_build_object('status', 'invalid', 'field', 'lines');
  end if;
  for ln in select * from jsonb_array_elements(p_lines) loop
    if coalesce((ln->>'qty')::int, 0) not between 1 and 1000 or coalesce((ln->>'price')::int, -1) < 0
       or (ln->>'item') is null then
      return json_build_object('status', 'invalid', 'field', 'lines');
    end if;
  end loop;

  select * into src from sources where id = p_source and archived_at is null;
  if not found then return json_build_object('status', 'invalid', 'field', 'source'); end if;
  if src.requires_event and not exists (select 1 from events where id = p_event and archived_at is null) then
    return json_build_object('status', 'invalid', 'field', 'event');
  end if;
  if p_event is not null and not exists (select 1 from events where id = p_event) then
    return json_build_object('status', 'invalid', 'field', 'event');
  end if;
  if not exists (select 1 from payment_methods where id = p_pay and archived_at is null) then
    return json_build_object('status', 'invalid', 'field', 'payment');
  end if;
  if coalesce(array_length(p_tags, 1), 0) > 0 and exists (
       select 1 from unnest(p_tags) t(id) left join tags g on g.id = t.id and g.archived_at is null where g.id is null) then
    return json_build_object('status', 'invalid', 'field', 'tags');
  end if;

  if k is not null then
    select * into c from promo_codes where code = k for update;
    if not found then return json_build_object('status', 'promo_unknown'); end if;
    if c.claimed_at is null then return json_build_object('status', 'promo_unclaimed'); end if;
    if c.redeemed_at is not null then return json_build_object('status', 'promo_used'); end if;
  end if;

  -- lock the caps in a fixed order, then check stock for the whole basket
  for need in
    select (l->>'item')::int as item, sum((l->>'qty')::int) as qty
    from jsonb_array_elements(p_lines) l group by 1 order by 1
  loop
    select * into it from inventory_items where id = need.item for update;
    if not found then return json_build_object('status', 'invalid', 'field', 'item'); end if;
    select coalesce(sum(qty), 0) into used from inventory_moves where item_id = need.item and voided_at is null;
    if used + need.qty > it.start_qty then
      return json_build_object('status', 'not_enough', 'item', it.name, 'left', it.start_qty - used);
    end if;
  end loop;

  insert into orders (kind, source_id, event_id, pay_method_id, promo_code, staff_id, note)
  values ('sale', p_source, p_event, p_pay, k, me, nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  returning id into ord;

  for ln in select * from jsonb_array_elements(p_lines) loop
    select * into it from inventory_items where id = (ln->>'item')::int;
    insert into inventory_moves (item_id, kind, qty, price, note, order_id, source_id, event_id, pay_method_id,
                                 promo_code, list_price, staff_id)
    values (it.id, 'sold', (ln->>'qty')::int, (ln->>'price')::int,
            nullif(left(btrim(coalesce(p_note, '')), 500), ''),
            ord, p_source, p_event, p_pay, k, it.price, me)
    returning id into mid;
    first_move := coalesce(first_move, mid);
  end loop;

  insert into taggings (tag_id, target_table, target_id)
  select distinct t, 'orders', ord from unnest(coalesce(p_tags, '{}')) t on conflict do nothing;

  if k is not null then
    update promo_codes set redeemed_at = now(), redeemed_by = me, move_id = first_move where code = k;
  end if;
  return json_build_object('status', 'ok', 'order', ord);
end $$;

-- keep pieces (gift, sample, own use): no money in, a reason tag
create or replace function hq_keep(p_item int, p_qty int, p_tags int[], p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare it inventory_items; used int; ord bigint;
begin
  if not hq_is_member() then return json_build_object('status', 'not_member'); end if;
  if coalesce(p_qty, 0) not between 1 and 1000 then return json_build_object('status', 'invalid', 'field', 'qty'); end if;
  if coalesce(array_length(p_tags, 1), 0) > 0 and exists (
       select 1 from unnest(p_tags) t(id) left join tags g on g.id = t.id and g.archived_at is null where g.id is null) then
    return json_build_object('status', 'invalid', 'field', 'tags');
  end if;
  select * into it from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'invalid', 'field', 'item'); end if;
  select coalesce(sum(qty), 0) into used from inventory_moves where item_id = p_item and voided_at is null;
  if used + p_qty > it.start_qty then
    return json_build_object('status', 'not_enough', 'item', it.name, 'left', it.start_qty - used);
  end if;
  insert into orders (kind, staff_id, note) values ('keep', auth.uid(), nullif(left(btrim(coalesce(p_note, '')), 500), ''))
  returning id into ord;
  insert into inventory_moves (item_id, kind, qty, note, order_id, list_price, staff_id)
  values (p_item, 'kept', p_qty, nullif(left(btrim(coalesce(p_note, '')), 500), ''), ord, it.price, auth.uid());
  insert into taggings (tag_id, target_table, target_id)
  select distinct t, 'orders', ord from unnest(coalesce(p_tags, '{}')) t on conflict do nothing;
  return json_build_object('status', 'ok', 'order', ord);
end $$;

-- undo = void (never delete). Admin: anything. Staff: own sales from today (Cairo) only.
-- Give p_order for HQ entries, or p_move for an old entry from the PIN page (admins only).
create or replace function hq_void(p_order bigint, p_move bigint, p_reason text)
returns json language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); adm boolean := hq_is_admin(); o orders; m inventory_moves;
  r text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
begin
  if not hq_is_member() then return json_build_object('status', 'not_member'); end if;
  if r is null then return json_build_object('status', 'invalid', 'field', 'reason'); end if;

  if p_order is not null then
    select * into o from orders where id = p_order for update;
    if not found then return json_build_object('status', 'not_found'); end if;
    if o.voided_at is not null then return json_build_object('status', 'already_void'); end if;
    if not adm and (o.staff_id is distinct from me
                    or (o.created_at at time zone 'Africa/Cairo')::date <> (now() at time zone 'Africa/Cairo')::date) then
      return json_build_object('status', 'not_allowed');
    end if;
    update orders set voided_at = now(), voided_by = me, void_reason = r where id = o.id;
    update inventory_moves set voided_at = now(), voided_by = me, void_reason = r where order_id = o.id and voided_at is null;
    update promo_codes set redeemed_at = null, redeemed_by = null, move_id = null
      where move_id in (select id from inventory_moves where order_id = o.id);
    return json_build_object('status', 'ok');
  end if;

  if not adm then return json_build_object('status', 'not_allowed'); end if;
  select * into m from inventory_moves where id = p_move for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if m.voided_at is not null then return json_build_object('status', 'already_void'); end if;
  if m.order_id is not null then return hq_void(m.order_id, null, r); end if;
  update inventory_moves set voided_at = now(), voided_by = me, void_reason = r where id = m.id;
  return json_build_object('status', 'ok');
end $$;

-- edit a cap (admins): name, price, total stock, color. Stock can't go below what's sold + kept.
create or replace function hq_update_item(p_item int, p_name text, p_price int, p_start_qty int, p_color text)
returns json language plpgsql security definer set search_path = public as $$
declare used int;
begin
  if not hq_is_admin() then return json_build_object('status', 'not_allowed'); end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 60 or coalesce(p_price, -1) < 0
     or coalesce(p_start_qty, -1) < 0 or coalesce(p_color, '') !~ '^#[0-9A-Fa-f]{6}$' then
    return json_build_object('status', 'invalid');
  end if;
  perform 1 from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'invalid'); end if;
  select coalesce(sum(qty), 0) into used from inventory_moves where item_id = p_item and voided_at is null;
  if p_start_qty < used then return json_build_object('status', 'below_used', 'used', used); end if;
  update inventory_items set name = btrim(p_name), price = p_price, start_qty = p_start_qty, color = upper(p_color)
  where id = p_item;
  return json_build_object('status', 'ok');
end $$;

-- small dashboard for everyone; money parts only for admins. Days in Cairo time.
create or replace function hq_dashboard(p_from date, p_to date)
returns json language plpgsql stable security definer set search_path = public as $$
declare adm boolean := hq_is_admin(); me uuid := auth.uid();
        today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not hq_is_member() then return json_build_object('status', 'not_member'); end if;
  return json_build_object(
    'status', 'ok',
    'units_sold', (select coalesce(sum(qty), 0) from inventory_moves
                   where kind = 'sold' and voided_at is null
                     and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
    'my_day', (select json_build_object('orders', count(distinct m.order_id), 'units', coalesce(sum(m.qty), 0),
                                        'amount', coalesce(sum(m.qty * m.price), 0))
               from inventory_moves m
               where m.staff_id = me and m.kind = 'sold' and m.voided_at is null
                 and (m.created_at at time zone 'Africa/Cairo')::date = today),
    'net_sales', case when adm then (select coalesce(sum(qty * price), 0) from inventory_moves
                   where kind = 'sold' and voided_at is null
                     and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to) end,
    'orders', case when adm then (select count(*) from orders
                   where kind = 'sale' and voided_at is null
                     and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to) end,
    'by_payment', case when adm then (select coalesce(json_agg(x order by x.amount desc), '[]'::json) from (
                   select coalesce(p.name, 'Not recorded') as name, coalesce(p.color, '#555555') as color,
                          sum(m.qty * m.price) as amount
                   from inventory_moves m left join payment_methods p on p.id = m.pay_method_id
                   where m.kind = 'sold' and m.voided_at is null
                     and (m.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
                   group by p.name, p.color) x) end,
    'by_source', case when adm then (select coalesce(json_agg(x order by x.amount desc), '[]'::json) from (
                   select coalesce(s.name, 'Not recorded') as name, coalesce(s.color, '#555555') as color,
                          sum(m.qty * m.price) as amount
                   from inventory_moves m left join sources s on s.id = m.source_id
                   where m.kind = 'sold' and m.voided_at is null
                     and (m.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
                   group by s.name, s.color) x) end
  );
end $$;

revoke all on function hq_role(), hq_is_admin(), hq_is_member(), hq_stock(), hq_check_promo(text),
  hq_sell(jsonb, int, int, int, text, int[], text), hq_keep(int, int, int[], text), hq_void(bigint, bigint, text),
  hq_update_item(int, text, int, int, text), hq_dashboard(date, date), hq_log_change(), hq_log_readonly()
  from public, anon;
grant execute on function hq_role(), hq_is_admin(), hq_is_member(), hq_stock(), hq_check_promo(text),
  hq_sell(jsonb, int, int, int, text, int[], text), hq_keep(int, int, int[], text), hq_void(bigint, bigint, text),
  hq_update_item(int, text, int, int, text), hq_dashboard(date, date) to authenticated;

-- ---------- 6b. Server-only helpers (secret key): members and sign-in log ----------
-- p_actor = the admin doing it, so the activity log names them.
create or replace function hq_srv_save_profile(p_actor uuid, p_id uuid, p_username text, p_display_name text,
                                               p_role text, p_titles text[], p_active boolean, p_must_change boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('hq.actor', coalesce(p_actor::text, ''), true);
  insert into profiles (id, username, display_name, role, titles, active, must_change_password)
  values (p_id, p_username, btrim(p_display_name), p_role, coalesce(p_titles, '{}'), coalesce(p_active, true),
          coalesce(p_must_change, true))
  on conflict (id) do update set display_name = excluded.display_name, role = excluded.role,
    titles = excluded.titles, active = excluded.active, must_change_password = excluded.must_change_password;
end $$;

create or replace function hq_srv_log(p_actor uuid, p_action text, p_area text, p_row text, p_detail text)
returns void language sql security definer set search_path = public as $$
  insert into activity_log (actor, actor_name, action, area, row_id, detail)
  values (p_actor, coalesce((select display_name from profiles where id = p_actor), 'HQ server'),
          p_action, p_area, p_row, left(p_detail, 500));
$$;

revoke all on function hq_srv_save_profile(uuid, uuid, text, text, text, text[], boolean, boolean),
                       hq_srv_log(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function hq_srv_save_profile(uuid, uuid, text, text, text, text[], boolean, boolean),
                          hq_srv_log(uuid, text, text, text, text) to service_role;
grant all on login_attempts to service_role;

-- ---------- 7. Keep the old PIN page in step (functions only, no rows touched) ----------
-- Voided sales no longer count, and "Undo" there now voids instead of deleting.
create or replace function inv_state(p_pin text)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  return json_build_object(
    'status', 'ok',
    'items', coalesce((
      select json_agg(x order by x.sort, x.id) from (
        select i.id, i.name, i.start_qty, i.price, i.sort, i.color,
               coalesce(sum(m.qty) filter (where m.kind = 'sold'), 0)           as sold,
               coalesce(sum(m.qty) filter (where m.kind = 'kept'), 0)           as kept,
               coalesce(sum(m.qty * m.price) filter (where m.kind = 'sold'), 0) as revenue
        from inventory_items i
        left join inventory_moves m on m.item_id = i.id and m.voided_at is null
        group by i.id
      ) x), '[]'::json),
    'moves', coalesce((
      select json_agg(json_build_object(
               'id', m.id, 'item_id', m.item_id, 'item', i.name, 'color', i.color, 'kind', m.kind,
               'qty', m.qty, 'price', m.price, 'note', m.note, 'created_at', m.created_at)
             order by m.created_at desc, m.id desc)
      from inventory_moves m join inventory_items i on i.id = m.item_id
      where m.voided_at is null), '[]'::json)
  );
end $$;

create or replace function inv_add(p_pin text, p_item int, p_kind text, p_qty int, p_price int, p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare it inventory_items; used int;
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  if coalesce(p_kind, '') not in ('sold', 'kept') or coalesce(p_qty, 0) < 1 or p_qty > 1000
     or coalesce(p_price, 0) < 0 then
    return json_build_object('status', 'invalid');
  end if;
  select * into it from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'invalid'); end if;
  select coalesce(sum(qty), 0) into used from inventory_moves where item_id = p_item and voided_at is null;
  if used + p_qty > it.start_qty then
    return json_build_object('status', 'not_enough', 'left', it.start_qty - used);
  end if;
  insert into inventory_moves (item_id, kind, qty, price, note, list_price)
  values (p_item, p_kind, p_qty, case when p_kind = 'sold' then coalesce(p_price, it.price) end,
          nullif(left(btrim(coalesce(p_note, '')), 500), ''), it.price);
  return json_build_object('status', 'ok');
end $$;

create or replace function inv_delete(p_pin text, p_move bigint)
returns json language plpgsql security definer set search_path = public as $$
declare m inventory_moves;
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  select * into m from inventory_moves where id = p_move and voided_at is null for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if m.order_id is not null then                                     -- an HQ basket: void all of it
    update orders set voided_at = now(), void_reason = 'Undo on old /inventory page' where id = m.order_id;
    update inventory_moves set voided_at = now(), void_reason = 'Undo on old /inventory page'
      where order_id = m.order_id and voided_at is null;
    update promo_codes set redeemed_at = null, redeemed_by = null, move_id = null
      where move_id in (select id from inventory_moves where order_id = m.order_id);
  else
    update inventory_moves set voided_at = now(), void_reason = 'Undo on old /inventory page' where id = m.id;
  end if;
  return json_build_object('status', 'ok');
end $$;

create or replace function inv_update_item(p_pin text, p_item int, p_name text, p_price int, p_start_qty int,
                                           p_color text)
returns json language plpgsql security definer set search_path = public as $$
declare used int;
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 60
     or coalesce(p_price, -1) < 0 or coalesce(p_start_qty, -1) < 0
     or coalesce(p_color, '') !~ '^#[0-9A-Fa-f]{6}$' then
    return json_build_object('status', 'invalid');
  end if;
  perform 1 from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'invalid'); end if;
  select coalesce(sum(qty), 0) into used from inventory_moves where item_id = p_item and voided_at is null;
  if p_start_qty < used then return json_build_object('status', 'below_used', 'used', used); end if;
  update inventory_items set name = btrim(p_name), price = p_price, start_qty = p_start_qty,
                             color = upper(p_color) where id = p_item;
  return json_build_object('status', 'ok');
end $$;

-- ---------- Check ----------
select (select count(*) from sources) as sources, (select count(*) from events) as events,
       (select count(*) from payment_methods) as payment_methods, (select count(*) from tags) as tags,
       (select count(*) from inventory_items) as caps, (select count(*) from inventory_moves) as entries_untouched;
