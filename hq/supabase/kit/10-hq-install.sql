-- =====================================================================
-- cap'S,hit HQ: 10 INSTALL  (run on STAGING first, then LIVE)
--
-- Adds everything HQ needs: members + roles, Cashier v2 (orders, payment
-- methods, sources, events, tags, promo link, staff name, void), stock
-- costs + restocks + adjustments, expenses, other income, partner money,
-- cash counts, special-order pipeline, activity log, and the profit math.
--
-- ADD-ONLY. It creates new tables and adds EMPTY columns to existing ones.
-- No existing row is changed or deleted. The old PIN pages (/staff,
-- /dashboard, /inventory) keep working, and /inventory now uses the same
-- stock math as HQ so both always agree.
--
-- Safe to re-run. Paste the whole file into Supabase → SQL Editor → Run.
-- Before:  run 90-verify-numbers.sql and save the result.
-- After:   run 90-verify-numbers.sql again: the numbers must be identical.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) Prerequisites: stop (and change nothing) if this isn't the cap'S,hit DB
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.inventory_items') is null or to_regclass('public.inventory_moves') is null
     or to_regclass('public.promo_codes') is null or to_regclass('public.app_settings') is null then
    raise exception 'cap''S,hit tables not found (inventory_items, inventory_moves, promo_codes, app_settings). Nothing changed.';
  end if;
  if to_regprocedure('auth.uid()') is null then
    raise exception 'Supabase auth schema not found. Nothing changed.';
  end if;
end $$;

-- =====================================================================
-- 1) MEMBERS
-- =====================================================================
create table if not exists public.profiles (
  id                   uuid primary key references auth.users(id) on delete restrict,
  username             text not null unique check (username ~ '^[a-z0-9._-]{3,30}$'),
  display_name         text not null check (char_length(display_name) between 1 and 60),
  role                 text not null default 'staff' check (role in ('admin', 'staff')),
  titles               text[] not null default '{}',
  is_partner           boolean not null default false,
  active               boolean not null default true,
  must_change_password boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz
);

-- A new Auth user (created by HQ's server with the secret key, or in the
-- Supabase dashboard) gets a profile automatically. ALWAYS as staff:
-- only an admin (or 12-hq-admins.sql) can promote someone.
create or replace function public.hq_handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_user text; v_name text;
begin
  v_user := lower(coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(coalesce(new.email, ''), '@', 1)));
  v_user := regexp_replace(v_user, '[^a-z0-9._-]', '', 'g');
  if char_length(v_user) < 3 then v_user := 'user-' || left(new.id::text, 8); end if;
  v_name := left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), v_user), 60);
  insert into public.profiles (id, username, display_name)
  values (new.id, left(v_user, 30), v_name)
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists hq_on_auth_user_created on auth.users;
create trigger hq_on_auth_user_created after insert on auth.users
  for each row execute function public.hq_handle_new_user();

-- Who is calling?
create or replace function public.hq_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active;
$$;
create or replace function public.hq_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from profiles where id = auth.uid() and active), false);
$$;
create or replace function public.hq_is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active);
$$;

-- Never leave the app without an active admin
create or replace function public.hq_guard_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and old.active and (new.role <> 'admin' or not new.active)
     and not exists (select 1 from profiles where id <> old.id and role = 'admin' and active) then
    raise exception 'last_admin: at least one active admin must remain';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists hq_profiles_guard on public.profiles;
create trigger hq_profiles_guard before update on public.profiles
  for each row execute function public.hq_guard_last_admin();

-- =====================================================================
-- 2) LISTS (admins manage them in Settings)
-- =====================================================================
create table if not exists public.payment_methods (
  id              serial primary key,
  name            text not null check (char_length(name) between 1 and 40),
  opening_balance numeric(12,2) not null default 0,
  sort            int not null default 0,
  archived_at     timestamptz
);
create unique index if not exists payment_methods_name_uniq on public.payment_methods (lower(name));

create table if not exists public.sources (
  id          serial primary key,
  name        text not null check (char_length(name) between 1 and 40),
  needs_event boolean not null default false,       -- true for "Event": a sale must pick which event
  sort        int not null default 0,
  archived_at timestamptz
);
create unique index if not exists sources_name_uniq on public.sources (lower(name));

create table if not exists public.events (
  id         serial primary key,
  name       text not null check (char_length(name) between 1 and 80),
  starts_on  date,
  ends_on    date,
  location   text,
  status     text not null default 'upcoming' check (status in ('upcoming', 'active', 'done')),
  note       text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index if not exists events_one_active on public.events (status) where status = 'active';

create table if not exists public.money_categories (
  id          serial primary key,
  kind        text not null check (kind in ('expense', 'income')),
  name        text not null check (char_length(name) between 1 and 40),
  color       text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  is_stock    boolean not null default false,       -- the "Stock" expense category (restocks)
  sort        int not null default 0,
  archived_at timestamptz,
  check (not is_stock or kind = 'expense')
);
create unique index if not exists money_categories_name_uniq on public.money_categories (kind, lower(name));
create unique index if not exists money_categories_one_stock on public.money_categories (is_stock) where is_stock;

create table if not exists public.tags (
  id          serial primary key,
  name        text not null check (char_length(name) between 1 and 40),
  color       text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  archived_at timestamptz
);
create unique index if not exists tags_name_uniq on public.tags (lower(name));

create table if not exists public.taggings (
  tag_id    int    not null references public.tags(id) on delete restrict,
  entity    text   not null check (entity in ('order', 'expense', 'income', 'restock', 'partner', 'lead')),
  entity_id bigint not null,
  primary key (tag_id, entity, entity_id)
);
create index if not exists taggings_entity_idx on public.taggings (entity, entity_id);

-- =====================================================================
-- 3) CASHIER: orders + new columns on existing tables (all start empty)
-- =====================================================================
create table if not exists public.orders (
  id             bigserial primary key,
  kind           text not null check (kind in ('sold', 'kept')),
  source_id      int  references public.sources(id),
  event_id       int  references public.events(id),
  pay_method_id  int  references public.payment_methods(id),
  promo_code     text,
  customer_name  text check (char_length(customer_name) <= 80),
  customer_phone text check (char_length(customer_phone) <= 30),
  note           text check (char_length(note) <= 500),
  staff_id       uuid references public.profiles(id) default auth.uid(),
  lead_id        bigint,
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  voided_by      uuid references public.profiles(id),
  void_reason    text check (char_length(void_reason) <= 200)
);
create index if not exists orders_created_idx on public.orders (created_at desc);

alter table public.inventory_items add column if not exists cost_per_piece numeric(14,4) not null default 0;  -- average cost, 4 decimals so it never drifts
alter table public.inventory_items add column if not exists photo_url      text;
alter table public.inventory_items add column if not exists low_stock_at   int not null default 3;
alter table public.inventory_items add column if not exists archived_at    timestamptz;

alter table public.inventory_moves add column if not exists order_id       bigint references public.orders(id);
alter table public.inventory_moves add column if not exists list_price     int;            -- cap price at sale time (discount = list − price)
alter table public.inventory_moves add column if not exists cost_per_piece numeric(14,4);  -- cap cost at sale time
alter table public.inventory_moves add column if not exists staff_id       uuid references public.profiles(id);
alter table public.inventory_moves add column if not exists voided_at      timestamptz;
alter table public.inventory_moves add column if not exists voided_by      uuid references public.profiles(id);
alter table public.inventory_moves add column if not exists void_reason    text;
create index if not exists inventory_moves_order_idx on public.inventory_moves (order_id);

alter table public.promo_codes add column if not exists redeemed_by uuid references public.profiles(id);
alter table public.promo_codes add column if not exists order_id    bigint references public.orders(id);
-- keep the drop reserve the same shape, so 05-drop.sql can still be re-run
do $$ begin
  if to_regclass('public.promo_codes_reserve') is not null then
    alter table public.promo_codes_reserve add column if not exists redeemed_by uuid;
    alter table public.promo_codes_reserve add column if not exists order_id    bigint;
  end if;
end $$;

-- =====================================================================
-- 4) STOCK: restocks with cost, adjustments
-- =====================================================================
create table if not exists public.stock_restocks (
  id             bigserial primary key,
  item_id        int  not null references public.inventory_items(id),
  qty            int  not null check (qty between 1 and 100000),
  cost_per_piece numeric(12,2) not null check (cost_per_piece >= 0),
  supplier       text check (char_length(supplier) <= 80),
  restock_date   date not null default ((now() at time zone 'Africa/Cairo')::date),
  pay_method_id  int  references public.payment_methods(id),
  paid_by        uuid references public.profiles(id),          -- null = the business paid
  expense_id     bigint,
  note           text check (char_length(note) <= 500),
  receipt_path   text,
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  voided_by      uuid references public.profiles(id),
  void_reason    text check (char_length(void_reason) <= 200)
);
create index if not exists stock_restocks_item_idx on public.stock_restocks (item_id);

create table if not exists public.stock_adjustments (
  id             bigserial primary key,
  item_id        int  not null references public.inventory_items(id),
  qty            int  not null check (qty <> 0 and qty between -100000 and 100000),   -- −2 lost, +1 found
  cost_per_piece numeric(14,4) not null default 0,
  reason         text not null check (char_length(reason) between 2 and 200),
  note           text check (char_length(note) <= 500),
  created_by     uuid references public.profiles(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  voided_by      uuid references public.profiles(id),
  void_reason    text check (char_length(void_reason) <= 200)
);
create index if not exists stock_adjustments_item_idx on public.stock_adjustments (item_id);

-- =====================================================================
-- 5) MONEY
-- =====================================================================
create table if not exists public.expenses (
  id            bigserial primary key,
  expense_date  date not null default ((now() at time zone 'Africa/Cairo')::date),
  amount        numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  category_id   int  not null references public.money_categories(id),
  pay_method_id int  not null references public.payment_methods(id),
  paid_by       uuid references public.profiles(id),            -- null = the business paid
  event_id      int  references public.events(id),
  note          text check (char_length(note) <= 500),
  receipt_path  text,
  restock_id    bigint unique references public.stock_restocks(id),
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz,
  voided_at     timestamptz,
  voided_by     uuid references public.profiles(id),
  void_reason   text check (char_length(void_reason) <= 200)
);
create index if not exists expenses_date_idx on public.expenses (expense_date desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stock_restocks_expense_fk') then
    alter table public.stock_restocks add constraint stock_restocks_expense_fk
      foreign key (expense_id) references public.expenses(id);
  end if;
end $$;

create table if not exists public.other_income (
  id            bigserial primary key,
  income_date   date not null default ((now() at time zone 'Africa/Cairo')::date),
  amount        numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  category_id   int  not null references public.money_categories(id),
  pay_method_id int  not null references public.payment_methods(id),
  event_id      int  references public.events(id),
  note          text check (char_length(note) <= 500),
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz,
  voided_at     timestamptz,
  voided_by     uuid references public.profiles(id),
  void_reason   text check (char_length(void_reason) <= 200)
);
create index if not exists other_income_date_idx on public.other_income (income_date desc);

create table if not exists public.partner_moves (
  id            bigserial primary key,
  member_id     uuid not null references public.profiles(id),
  kind          text not null check (kind in ('money_in', 'pay_back', 'profit_share')),
  amount        numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  pay_method_id int  not null references public.payment_methods(id),
  move_date     date not null default ((now() at time zone 'Africa/Cairo')::date),
  note          text check (char_length(note) <= 500),
  created_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz,
  voided_at     timestamptz,
  voided_by     uuid references public.profiles(id),
  void_reason   text check (char_length(void_reason) <= 200)
);

create table if not exists public.cash_counts (
  id            bigserial primary key,
  pay_method_id int  not null references public.payment_methods(id),
  counted       numeric(12,2) not null,
  expected      numeric(12,2) not null,
  difference    numeric(12,2) generated always as (counted - expected) stored,
  note          text check (char_length(note) <= 500),
  counted_by    uuid references public.profiles(id) default auth.uid(),
  counted_at    timestamptz not null default now()
);

-- =====================================================================
-- 6) SPECIAL-ORDER PIPELINE
-- =====================================================================
create table if not exists public.pipelines (
  id          serial primary key,
  name        text not null check (char_length(name) between 1 and 60),
  sort        int not null default 0,
  archived_at timestamptz
);
create unique index if not exists pipelines_name_uniq on public.pipelines (lower(name));

create table if not exists public.pipeline_stages (
  id          serial primary key,
  pipeline_id int  not null references public.pipelines(id) on delete restrict,
  name        text not null check (char_length(name) between 1 and 40),
  color       text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort        int  not null default 0,
  outcome     text not null default 'open' check (outcome in ('open', 'won', 'lost'))
);
create unique index if not exists pipeline_stages_name_uniq on public.pipeline_stages (pipeline_id, lower(name));
create unique index if not exists pipeline_stages_one_won  on public.pipeline_stages (pipeline_id) where outcome = 'won';
create unique index if not exists pipeline_stages_one_lost on public.pipeline_stages (pipeline_id) where outcome = 'lost';

create table if not exists public.leads (
  id               bigserial primary key,
  pipeline_id      int  not null references public.pipelines(id),
  stage_id         int  not null references public.pipeline_stages(id) on delete restrict,
  name             text not null check (char_length(name) between 1 and 80),
  phone            text check (char_length(phone) <= 30),
  instagram        text check (char_length(instagram) <= 60),
  source_id        int  references public.sources(id),
  request          text check (char_length(request) <= 2000),
  qty              int  check (qty between 1 and 100000),
  quoted_value     numeric(12,2) check (quoted_value >= 0),
  deposit          numeric(12,2) not null default 0 check (deposit >= 0),
  due_date         date,
  follow_up_on     date,
  owner_id         uuid references public.profiles(id),
  lost_reason      text check (char_length(lost_reason) <= 200),
  won_order_id     bigint references public.orders(id),
  image_paths      text[] not null default '{}',
  created_by       uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz,
  stage_changed_at timestamptz not null default now()
);
create index if not exists leads_stage_idx on public.leads (stage_id);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_lead_fk') then
    alter table public.orders add constraint orders_lead_fk foreign key (lead_id) references public.leads(id);
  end if;
end $$;

create table if not exists public.lead_activities (
  id         bigserial primary key,
  lead_id    bigint not null references public.leads(id),
  kind       text not null check (kind in ('note', 'call', 'message', 'stage_change', 'follow_up')),
  body       text check (char_length(body) <= 2000),
  from_stage int references public.pipeline_stages(id),
  to_stage   int references public.pipeline_stages(id),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists lead_activities_lead_idx on public.lead_activities (lead_id, created_at desc);

-- stage must belong to the lead's pipeline; Lost needs a reason; log every move
create or replace function public.hq_leads_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_outcome text; v_pipe int;
begin
  select outcome, pipeline_id into v_outcome, v_pipe from pipeline_stages where id = new.stage_id;
  if v_pipe is distinct from new.pipeline_id then
    raise exception 'stage_not_in_pipeline';
  end if;
  if v_outcome = 'lost' and coalesce(btrim(new.lost_reason), '') = '' then
    raise exception 'lost_reason_required';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    if new.stage_id is distinct from old.stage_id then
      new.stage_changed_at := now();
      insert into lead_activities (lead_id, kind, from_stage, to_stage)
      values (new.id, 'stage_change', old.stage_id, new.stage_id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists hq_leads_guard on public.leads;
create trigger hq_leads_guard before insert or update on public.leads
  for each row execute function public.hq_leads_guard();

-- =====================================================================
-- 7) ACTIVITY LOG (append-only, admins read it) + sign-in attempts
-- =====================================================================
create table if not exists public.activity_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  actor      uuid references public.profiles(id),     -- null = old PIN pages / system
  action     text not null,                            -- insert, update, void, delete, login, login_failed
  table_name text,
  row_id     text,
  before     jsonb,
  after      jsonb
);
create index if not exists activity_log_at_idx    on public.activity_log (at desc);
create index if not exists activity_log_actor_idx on public.activity_log (actor, at desc);

create table if not exists public.login_attempts (
  id       bigserial primary key,
  username text not null,
  ok       boolean not null,
  at       timestamptz not null default now()
);
create index if not exists login_attempts_user_idx on public.login_attempts (username, at desc);

create or replace function public.hq_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_action text := lower(tg_op); v_old jsonb; v_new jsonb;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    if v_old = v_new then return new; end if;
    if (v_old->>'voided_at') is null and (v_new->>'voided_at') is not null then v_action := 'void'; end if;
  end if;
  insert into activity_log (actor, action, table_name, row_id, before, after)
  values ((select id from profiles where id = auth.uid()), v_action, tg_table_name,
          coalesce(v_new->>'id', v_old->>'id'), v_old, v_new);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'inventory_items', 'inventory_moves', 'orders', 'stock_restocks', 'stock_adjustments',
    'expenses', 'other_income', 'partner_moves', 'cash_counts', 'payment_methods', 'sources', 'events',
    'money_categories', 'tags', 'taggings', 'pipelines', 'pipeline_stages', 'leads', 'lead_activities']
  loop
    execute format('drop trigger if exists hq_audit on public.%I', t);
    execute format('create trigger hq_audit after insert or update or delete on public.%I
                    for each row execute function public.hq_audit()', t);
  end loop;
end $$;

-- the log itself can never be edited or deleted (not even by admins)
create or replace function public.hq_log_readonly() returns trigger
language plpgsql as $$
begin
  raise exception 'activity_log is append-only';
end $$;
drop trigger if exists hq_log_readonly on public.activity_log;
create trigger hq_log_readonly before update or delete on public.activity_log
  for each row execute function public.hq_log_readonly();

-- updated_at on money rows
create or replace function public.hq_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['expenses', 'other_income', 'partner_moves'] loop
    execute format('drop trigger if exists hq_touch on public.%I', t);
    execute format('create trigger hq_touch before update on public.%I for each row execute function public.hq_touch()', t);
  end loop;
end $$;

-- a restock's expense can only change through the restock (void + redo)
create or replace function public.hq_expense_guard() returns trigger
language plpgsql as $$
begin
  if old.restock_id is not null and coalesce(current_setting('hq.internal', true), '') <> 'on'
     and (new.amount is distinct from old.amount or new.category_id is distinct from old.category_id
          or new.voided_at is distinct from old.voided_at or new.restock_id is distinct from old.restock_id) then
    raise exception 'restock_expense: change or void the restock instead';
  end if;
  return new;
end $$;
drop trigger if exists hq_expense_guard on public.expenses;
create trigger hq_expense_guard before update on public.expenses
  for each row execute function public.hq_expense_guard();

-- =====================================================================
-- 8) STOCK MATH (one definition, used by HQ AND the old /inventory page)
--    left = start_qty + restocks ± adjustments − sold − kept   (voided rows ignored)
-- =====================================================================
create or replace function public.hq_stock_total(p_item int) returns int
language sql stable security definer set search_path = public as $$
  select i.start_qty
       + coalesce((select sum(r.qty) from stock_restocks r    where r.item_id = i.id and r.voided_at is null), 0)
       + coalesce((select sum(a.qty) from stock_adjustments a where a.item_id = i.id and a.voided_at is null), 0)
  from inventory_items i where i.id = p_item;
$$;
create or replace function public.hq_stock_used(p_item int) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0)::int from inventory_moves where item_id = p_item and voided_at is null;
$$;
create or replace function public.hq_stock_left(p_item int) returns int
language sql stable security definer set search_path = public as $$
  select hq_stock_total(p_item) - hq_stock_used(p_item);
$$;

-- an admin editing start stock directly can't push "left" below zero
create or replace function public.hq_items_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if hq_stock_left(new.id) < 0 then
    raise exception 'below_used: stock would go below what is already sold or kept';
  end if;
  return new;
end $$;
drop trigger if exists hq_items_guard on public.inventory_items;
create constraint trigger hq_items_guard after update of start_qty on public.inventory_items
  for each row execute function public.hq_items_guard();

-- =====================================================================
-- 9) MEMBER + SIGN-IN FUNCTIONS
-- =====================================================================
create or replace function public.hq_me() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', id, 'username', username, 'display_name', display_name, 'role', role,
                           'titles', titles, 'is_partner', is_partner,
                           'must_change_password', must_change_password)
  from profiles where id = auth.uid() and active;
$$;

create or replace function public.hq_password_changed() returns json
language plpgsql security definer set search_path = public as $$
begin
  update profiles set must_change_password = false where id = auth.uid();
  return json_build_object('status', case when found then 'ok' else 'not_signed_in' end);
end $$;

-- Admin edits a member (creating one + passwords happen in HQ's server code)
create or replace function public.hq_set_member(
  p_id uuid, p_display_name text, p_role text, p_titles text[], p_is_partner boolean, p_active boolean
) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if coalesce(p_role, '') not in ('admin', 'staff') or char_length(btrim(coalesce(p_display_name, ''))) not between 1 and 60 then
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

-- Called ONLY by HQ's server (secret key): lockout check + login log
create or replace function public.hq_auth_locked(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select count(*) >= 5 from login_attempts
   where username = lower(p_username) and not ok and at > now() - interval '15 minutes'
     and at > coalesce((select max(at) from login_attempts where username = lower(p_username) and ok), '-infinity');
$$;

create or replace function public.hq_auth_attempt(p_username text, p_ok boolean, p_user_id uuid default null) returns json
language plpgsql security definer set search_path = public as $$
begin
  insert into login_attempts (username, ok) values (lower(left(coalesce(p_username, ''), 60)), coalesce(p_ok, false));
  insert into activity_log (actor, action, table_name, row_id, after)
  values ((select id from profiles where id = p_user_id),
          case when p_ok then 'login' else 'login_failed' end, 'auth', p_user_id::text,
          jsonb_build_object('username', lower(p_username)));
  return json_build_object('status', 'ok', 'locked', hq_auth_locked(p_username));
end $$;

-- =====================================================================
-- 10) CASHIER FUNCTIONS
-- =====================================================================
-- Everything the Cashier screen needs, in one call. Staff never get costs.
create or replace function public.hq_cashier_state() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := hq_is_admin(); v_uid uuid := auth.uid();
        v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  return json_build_object(
    'status', 'ok',
    'me', hq_me(),
    'today', v_today,
    'items', coalesce((
      select json_agg(json_build_object(
        'id', i.id, 'name', i.name, 'price', i.price, 'color', i.color, 'photo_url', i.photo_url,
        'total', hq_stock_total(i.id), 'left', hq_stock_left(i.id),
        'sold', coalesce((select sum(qty) from inventory_moves m where m.item_id = i.id and m.kind = 'sold' and m.voided_at is null), 0),
        'kept', coalesce((select sum(qty) from inventory_moves m where m.item_id = i.id and m.kind = 'kept' and m.voided_at is null), 0),
        'low_stock_at', i.low_stock_at,
        'cost_per_piece', case when v_admin then round(i.cost_per_piece, 2) end)
        order by i.sort, i.id)
      from inventory_items i where i.archived_at is null), '[]'::json),
    'sources', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'needs_event', needs_event) order by sort, id)
                         from sources where archived_at is null), '[]'::json),
    'events', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'status', status,
                                                          'starts_on', starts_on, 'ends_on', ends_on)
                                        order by (status = 'active') desc, starts_on desc nulls last, id desc)
                        from events), '[]'::json),
    'payment_methods', coalesce((select json_agg(json_build_object('id', id, 'name', name) order by sort, id)
                                 from payment_methods where archived_at is null), '[]'::json),
    'tags', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'color', color) order by lower(name))
                      from tags where archived_at is null), '[]'::json),
    'my_day', (select json_build_object(
                 'orders', count(distinct coalesce(m.order_id, -m.id)),
                 'units',  coalesce(sum(m.qty), 0),
                 'amount', coalesce(sum(m.qty * m.price), 0))
               from inventory_moves m left join orders o on o.id = m.order_id
               where m.kind = 'sold' and m.voided_at is null and coalesce(o.staff_id, m.staff_id) = v_uid
                 and (m.created_at at time zone 'Africa/Cairo')::date = v_today),
    'units_sold_today', (select coalesce(sum(qty), 0) from inventory_moves
                         where kind = 'sold' and voided_at is null
                           and (created_at at time zone 'Africa/Cairo')::date = v_today),
    -- history: admins see everything (latest 2000 lines), staff see their own (latest 300)
    'history', coalesce((
      select json_agg(h order by h.created_at desc, h.move_id desc) from (
        select m.id as move_id, m.order_id, m.created_at, m.item_id, i.name as item, i.color, m.kind, m.qty,
               m.price, coalesce(m.list_price, m.price) as list_price,
               coalesce(o.note, m.note) as note, s.name as source, e.name as event, pm.name as payment_method,
               p.display_name as staff, o.promo_code, o.customer_name,
               coalesce(o.voided_at, m.voided_at) as voided_at, coalesce(o.void_reason, m.void_reason) as void_reason,
               (select coalesce(json_agg(t.name order by t.name), '[]'::json) from taggings tg join tags t on t.id = tg.tag_id
                 where tg.entity = 'order' and tg.entity_id = m.order_id) as tags,
               case when v_admin then round(coalesce(m.cost_per_piece, i.cost_per_piece), 2) end as cost_per_piece
        from inventory_moves m
        join inventory_items i on i.id = m.item_id
        left join orders o on o.id = m.order_id
        left join sources s on s.id = o.source_id
        left join events e on e.id = o.event_id
        left join payment_methods pm on pm.id = o.pay_method_id
        left join profiles p on p.id = coalesce(o.staff_id, m.staff_id)
        where v_admin or coalesce(o.staff_id, m.staff_id) = v_uid
        order by m.created_at desc, m.id desc
        limit case when v_admin then 2000 else 300 end) h), '[]'::json)
  );
end $$;

-- Sell (or keep) a basket of caps in one go.
-- p_lines = [{"item_id":1,"qty":2,"price":400}, ...]   (price ignored for 'kept')
create or replace function public.hq_sell(
  p_kind text, p_lines jsonb,
  p_source_id int default null, p_event_id int default null, p_pay_method_id int default null,
  p_promo_code text default null, p_tag_ids int[] default '{}', p_note text default null,
  p_customer_name text default null, p_customer_phone text default null, p_lead_id bigint default null
) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_src sources%rowtype;
  v_code text; v_promo promo_codes%rowtype;
  v_order bigint; v_total numeric := 0;
  r record; v_left int;
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  if coalesce(p_kind, '') not in ('sold', 'kept') or jsonb_typeof(p_lines) is distinct from 'array'
     or jsonb_array_length(p_lines) not between 1 and 30 then
    return json_build_object('status', 'invalid', 'field', 'lines');
  end if;

  -- every line: a real, active cap, qty 1–1000, price ≥ 0 for sales
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    left join inventory_items i on i.id = (l->>'item_id')::int
    where i.id is null or i.archived_at is not null
       or coalesce((l->>'qty')::int, 0) not between 1 and 1000
       or (p_kind = 'sold' and coalesce((l->>'price')::numeric, -1) < 0)
       or (p_kind = 'sold' and (l->>'price')::numeric <> trunc((l->>'price')::numeric))) then
    return json_build_object('status', 'invalid', 'field', 'lines');
  end if;

  if p_kind = 'sold' then
    select * into v_src from sources where id = p_source_id and archived_at is null;
    if not found then return json_build_object('status', 'invalid', 'field', 'source'); end if;
    if not exists (select 1 from payment_methods where id = p_pay_method_id and archived_at is null) then
      return json_build_object('status', 'invalid', 'field', 'payment_method');
    end if;
    if v_src.needs_event and p_event_id is null then
      return json_build_object('status', 'invalid', 'field', 'event');
    end if;
  end if;
  if p_event_id is not null and not exists (select 1 from events where id = p_event_id) then
    return json_build_object('status', 'invalid', 'field', 'event');
  end if;
  if exists (select 1 from unnest(coalesce(p_tag_ids, '{}')) t(id)
             left join tags g on g.id = t.id where g.id is null or g.archived_at is not null) then
    return json_build_object('status', 'invalid', 'field', 'tags');
  end if;
  if p_lead_id is not null and not hq_is_admin() then
    return json_build_object('status', 'forbidden', 'field', 'lead');
  end if;

  -- promo code from the game: must be won and not used yet
  if nullif(btrim(coalesce(p_promo_code, '')), '') is not null then
    if p_kind <> 'sold' then return json_build_object('status', 'invalid', 'field', 'promo'); end if;
    v_code := upper(regexp_replace(p_promo_code, '\s', '', 'g'));
    if v_code !~ '^HIT-' then v_code := 'HIT-' || v_code; end if;
    select * into v_promo from promo_codes where code = v_code for update;
    if not found or v_promo.claimed_at is null then
      return json_build_object('status', 'promo_not_found', 'code', v_code);
    end if;
    if v_promo.redeemed_at is not null then
      return json_build_object('status', 'promo_used', 'code', v_code, 'redeemed_at', v_promo.redeemed_at);
    end if;
  end if;

  -- lock the caps (always in id order, so two phones can't deadlock), then check stock
  perform 1 from inventory_items
   where id in (select (l->>'item_id')::int from jsonb_array_elements(p_lines) l) order by id for update;
  for r in select (l->>'item_id')::int as item_id, sum((l->>'qty')::int) as qty
             from jsonb_array_elements(p_lines) l group by 1 loop
    v_left := hq_stock_left(r.item_id);
    if r.qty > v_left then
      return json_build_object('status', 'not_enough', 'item_id', r.item_id, 'left', v_left);
    end if;
  end loop;

  insert into orders (kind, source_id, event_id, pay_method_id, promo_code, customer_name, customer_phone,
                      note, staff_id, lead_id)
  values (p_kind, p_source_id, p_event_id, case when p_kind = 'sold' then p_pay_method_id end, v_code,
          nullif(left(btrim(coalesce(p_customer_name, '')), 80), ''),
          nullif(left(btrim(coalesce(p_customer_phone, '')), 30), ''),
          nullif(left(btrim(coalesce(p_note, '')), 500), ''), v_uid, p_lead_id)
  returning id into v_order;

  insert into inventory_moves (item_id, kind, qty, price, list_price, cost_per_piece, note, order_id, staff_id)
  select i.id, p_kind, (l->>'qty')::int,
         case when p_kind = 'sold' then (l->>'price')::numeric::int end,
         i.price, i.cost_per_piece, null, v_order, v_uid
  from jsonb_array_elements(p_lines) l join inventory_items i on i.id = (l->>'item_id')::int;

  insert into taggings (tag_id, entity, entity_id)
  select distinct t, 'order', v_order from unnest(coalesce(p_tag_ids, '{}')) t
  on conflict do nothing;

  if v_code is not null then
    update promo_codes set redeemed_at = now(), redeemed_by = v_uid, order_id = v_order where id = v_promo.id;
  end if;

  if p_lead_id is not null then
    update leads l set won_order_id = v_order,
           stage_id = coalesce((select s.id from pipeline_stages s where s.pipeline_id = l.pipeline_id and s.outcome = 'won'), l.stage_id)
     where l.id = p_lead_id;
  end if;

  select coalesce(sum(qty * price), 0) into v_total from inventory_moves where order_id = v_order;
  return json_build_object('status', 'ok', 'order_id', v_order, 'total', v_total);
end $$;

-- Undo a sale/keep: voided, never deleted. Staff: own orders, same day only.
create or replace function public.hq_void_order(p_order_id bigint, p_reason text) returns json
language plpgsql security definer set search_path = public as $$
declare v_o orders%rowtype; v_uid uuid := auth.uid();
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 200 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  select * into v_o from orders where id = p_order_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v_o.voided_at is not null then return json_build_object('status', 'already_voided'); end if;
  if not hq_is_admin() and (v_o.staff_id is distinct from v_uid
       or (v_o.created_at at time zone 'Africa/Cairo')::date <> (now() at time zone 'Africa/Cairo')::date) then
    return json_build_object('status', 'forbidden');
  end if;
  update orders set voided_at = now(), voided_by = v_uid, void_reason = btrim(p_reason) where id = p_order_id;
  update inventory_moves set voided_at = now(), voided_by = v_uid, void_reason = btrim(p_reason)
   where order_id = p_order_id and voided_at is null;
  update promo_codes set redeemed_at = null, redeemed_by = null, order_id = null where order_id = p_order_id;
  update leads set won_order_id = null where won_order_id = p_order_id;
  return json_build_object('status', 'ok');
end $$;

-- Undo an old entry logged on the PIN page (no order). Admins only.
create or replace function public.hq_void_move(p_move_id bigint, p_reason text) returns json
language plpgsql security definer set search_path = public as $$
declare v_m inventory_moves%rowtype;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 200 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  select * into v_m from inventory_moves where id = p_move_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v_m.order_id is not null then return hq_void_order(v_m.order_id, p_reason); end if;
  if v_m.voided_at is not null then return json_build_object('status', 'already_voided'); end if;
  update inventory_moves set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason)
   where id = p_move_id;
  return json_build_object('status', 'ok');
end $$;

-- Fix the labels on a sale (never the amounts: void + redo for that). Admins.
-- Works on old PIN-page entries too: it creates their order on the fly.
-- Pass null to leave a field as it is; pass p_tag_ids to replace the tags.
create or replace function public.hq_label_sale(
  p_move_id bigint, p_source_id int default null, p_event_id int default null, p_pay_method_id int default null,
  p_note text default null, p_customer_name text default null, p_tag_ids int[] default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v_m inventory_moves%rowtype; v_order bigint;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  select * into v_m from inventory_moves where id = p_move_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v_m.voided_at is not null then return json_build_object('status', 'voided'); end if;
  if (p_source_id is not null and not exists (select 1 from sources where id = p_source_id))
     or (p_event_id is not null and not exists (select 1 from events where id = p_event_id))
     or (p_pay_method_id is not null and not exists (select 1 from payment_methods where id = p_pay_method_id))
     or (p_pay_method_id is not null and v_m.kind = 'kept') then
    return json_build_object('status', 'invalid');
  end if;
  v_order := v_m.order_id;
  if v_order is null then
    insert into orders (kind, created_at, staff_id, note) values (v_m.kind, v_m.created_at, null, null)
    returning id into v_order;
    update inventory_moves set order_id = v_order where id = p_move_id;
  end if;
  update orders set
    source_id     = coalesce(p_source_id, source_id),
    event_id      = coalesce(p_event_id, event_id),
    pay_method_id = coalesce(p_pay_method_id, pay_method_id),
    note          = coalesce(nullif(left(btrim(coalesce(p_note, '')), 500), ''), note),
    customer_name = coalesce(nullif(left(btrim(coalesce(p_customer_name, '')), 80), ''), customer_name)
  where id = v_order;
  if p_tag_ids is not null then
    delete from taggings where entity = 'order' and entity_id = v_order;
    insert into taggings (tag_id, entity, entity_id)
    select distinct t, 'order', v_order from unnest(p_tag_ids) t join tags g on g.id = t
    on conflict do nothing;
  end if;
  return json_build_object('status', 'ok', 'order_id', v_order);
end $$;

-- =====================================================================
-- 11) STOCK FUNCTIONS (admins)
-- =====================================================================
-- Go-live: set a cap's cost per piece AND stamp it on its old sales/keeps
-- that have no cost yet (so past profit is fixed, not recalculated later).
create or replace function public.hq_set_opening_cost(p_item int, p_cost numeric) returns json
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if p_cost is null or p_cost < 0 or p_cost > 1000000 then return json_build_object('status', 'invalid'); end if;
  update inventory_items set cost_per_piece = round(p_cost, 2) where id = p_item;
  if not found then return json_build_object('status', 'not_found'); end if;
  update inventory_moves set cost_per_piece = round(p_cost, 2) where item_id = p_item and cost_per_piece is null;
  get diagnostics n = row_count;
  return json_build_object('status', 'ok', 'old_entries_stamped', n);
end $$;

-- "+24 Grey at 160 EGP each": adds stock AND a Stock expense, updates average cost
create or replace function public.hq_restock(
  p_item int, p_qty int, p_cost numeric, p_pay_method_id int,
  p_paid_by uuid default null, p_supplier text default null, p_date date default null,
  p_note text default null, p_receipt_path text default null, p_tag_ids int[] default '{}'
) returns json
language plpgsql security definer set search_path = public as $$
declare v_it inventory_items%rowtype; v_left int; v_avg numeric; v_cat int; v_exp bigint; v_rs bigint;
        v_date date := coalesce(p_date, (now() at time zone 'Africa/Cairo')::date);
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if coalesce(p_qty, 0) not between 1 and 100000 or p_cost is null or p_cost < 0 or p_cost > 1000000 then
    return json_build_object('status', 'invalid');
  end if;
  if not exists (select 1 from payment_methods where id = p_pay_method_id and archived_at is null) then
    return json_build_object('status', 'invalid', 'field', 'payment_method');
  end if;
  if p_paid_by is not null and not exists (select 1 from profiles where id = p_paid_by) then
    return json_build_object('status', 'invalid', 'field', 'paid_by');
  end if;
  select id into v_cat from money_categories where is_stock;
  if v_cat is null then return json_build_object('status', 'no_stock_category'); end if;

  select * into v_it from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  v_left := greatest(hq_stock_left(p_item), 0);
  v_avg := round((v_left * v_it.cost_per_piece + p_qty * p_cost) / (v_left + p_qty), 4);

  perform set_config('hq.internal', 'on', true);
  insert into stock_restocks (item_id, qty, cost_per_piece, supplier, restock_date, pay_method_id, paid_by, note, receipt_path)
  values (p_item, p_qty, round(p_cost, 2), nullif(btrim(coalesce(p_supplier, '')), ''), v_date, p_pay_method_id,
          p_paid_by, nullif(btrim(coalesce(p_note, '')), ''), p_receipt_path)
  returning id into v_rs;
  insert into expenses (expense_date, amount, category_id, pay_method_id, paid_by, note, receipt_path, restock_id)
  values (v_date, round(p_qty * p_cost, 2), v_cat, p_pay_method_id, p_paid_by,
          left(format('Restock: +%s %s at %s EGP', p_qty, v_it.name, round(p_cost, 2))
               || coalesce(' · ' || nullif(btrim(p_note), ''), ''), 500),
          p_receipt_path, v_rs)
  returning id into v_exp;
  update stock_restocks set expense_id = v_exp where id = v_rs;
  update inventory_items set cost_per_piece = v_avg where id = p_item;
  insert into taggings (tag_id, entity, entity_id)
  select distinct t, 'restock', v_rs from unnest(coalesce(p_tag_ids, '{}')) t
  on conflict do nothing;
  perform set_config('hq.internal', 'off', true);
  return json_build_object('status', 'ok', 'restock_id', v_rs, 'expense_id', v_exp,
                           'expense_amount', round(p_qty * p_cost, 2), 'new_cost_per_piece', round(v_avg, 2),
                           'left', hq_stock_left(p_item));
end $$;

create or replace function public.hq_void_restock(p_id bigint, p_reason text) returns json
language plpgsql security definer set search_path = public as $$
declare v_r stock_restocks%rowtype; v_it inventory_items%rowtype; v_left int; v_avg numeric;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 200 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  select * into v_r from stock_restocks where id = p_id;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v_r.voided_at is not null then return json_build_object('status', 'already_voided'); end if;
  select * into v_it from inventory_items where id = v_r.item_id for update;
  v_left := hq_stock_left(v_r.item_id);
  if v_left - v_r.qty < 0 then
    return json_build_object('status', 'would_go_negative', 'left', v_left);
  end if;
  v_avg := case when v_left - v_r.qty > 0
                then greatest(round((v_left * v_it.cost_per_piece - v_r.qty * v_r.cost_per_piece) / (v_left - v_r.qty), 4), 0)
                else v_it.cost_per_piece end;
  perform set_config('hq.internal', 'on', true);
  update stock_restocks set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason) where id = p_id;
  update expenses set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason) where id = v_r.expense_id;
  update inventory_items set cost_per_piece = v_avg where id = v_r.item_id;
  perform set_config('hq.internal', 'off', true);
  return json_build_object('status', 'ok', 'new_cost_per_piece', round(v_avg, 2), 'left', hq_stock_left(v_r.item_id));
end $$;

-- Lost / damaged (negative) or found (positive) pieces
create or replace function public.hq_adjust_stock(p_item int, p_qty int, p_reason text, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_it inventory_items%rowtype; v_left int; v_id bigint;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if coalesce(p_qty, 0) = 0 or abs(p_qty) > 100000 or char_length(btrim(coalesce(p_reason, ''))) not between 2 and 200 then
    return json_build_object('status', 'invalid');
  end if;
  select * into v_it from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  v_left := hq_stock_left(p_item);
  if v_left + p_qty < 0 then return json_build_object('status', 'not_enough', 'left', v_left); end if;
  insert into stock_adjustments (item_id, qty, cost_per_piece, reason, note)
  values (p_item, p_qty, v_it.cost_per_piece, btrim(p_reason), nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return json_build_object('status', 'ok', 'adjustment_id', v_id, 'left', hq_stock_left(p_item));
end $$;

create or replace function public.hq_void_adjustment(p_id bigint, p_reason text) returns json
language plpgsql security definer set search_path = public as $$
declare v_a stock_adjustments%rowtype; v_left int;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 200 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;
  select * into v_a from stock_adjustments where id = p_id;
  if not found then return json_build_object('status', 'not_found'); end if;
  if v_a.voided_at is not null then return json_build_object('status', 'already_voided'); end if;
  perform 1 from inventory_items where id = v_a.item_id for update;
  v_left := hq_stock_left(v_a.item_id);
  if v_left - v_a.qty < 0 then return json_build_object('status', 'would_go_negative', 'left', v_left); end if;
  update stock_adjustments set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason) where id = p_id;
  return json_build_object('status', 'ok', 'left', hq_stock_left(v_a.item_id));
end $$;

-- =====================================================================
-- 12) MONEY: expected balance per payment method + cash count
-- =====================================================================
create or replace function public.hq_expected_balance(p_method int) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select opening_balance from payment_methods where id = p_method), 0)
    + coalesce((select sum(m.qty * m.price) from inventory_moves m join orders o on o.id = m.order_id
                 where o.pay_method_id = p_method and m.kind = 'sold' and m.voided_at is null and o.voided_at is null), 0)
    + coalesce((select sum(amount) from other_income  where pay_method_id = p_method and voided_at is null), 0)
    + coalesce((select sum(amount) from partner_moves where pay_method_id = p_method and voided_at is null and kind = 'money_in'), 0)
    - coalesce((select sum(amount) from partner_moves where pay_method_id = p_method and voided_at is null and kind <> 'money_in'), 0)
    - coalesce((select sum(amount) from expenses      where pay_method_id = p_method and voided_at is null and paid_by is null), 0);
$$;

create or replace function public.hq_count_cash(p_method int, p_counted numeric, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_exp numeric; v_id bigint;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if p_counted is null or not exists (select 1 from payment_methods where id = p_method) then
    return json_build_object('status', 'invalid');
  end if;
  v_exp := hq_expected_balance(p_method);
  insert into cash_counts (pay_method_id, counted, expected, note)
  values (p_method, round(p_counted, 2), v_exp, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return json_build_object('status', 'ok', 'id', v_id, 'expected', v_exp, 'difference', round(p_counted, 2) - v_exp);
end $$;

-- =====================================================================
-- 13) THE NUMBERS: profit math + everything the dashboard shows
-- =====================================================================
-- One row per money event. Real and cash profit are both sums over it.
create or replace view public.hq_v_ledger with (security_invoker = true) as
  -- cap sales
  select (coalesce(o.created_at, m.created_at) at time zone 'Africa/Cairo')::date as day,
         'sale'::text as kind, o.event_id, o.source_id, o.pay_method_id, m.item_id,
         coalesce(o.staff_id, m.staff_id) as staff_id, o.promo_code is not null as with_promo,
         m.qty::numeric as units,
         (m.qty * greatest(coalesce(m.list_price, m.price), m.price))::numeric as gross,   -- sold above list = no discount
         (m.qty * m.price)::numeric as net,
         round(m.qty * coalesce(m.cost_per_piece, i.cost_per_piece), 2) as cogs,
         0::numeric as kept_cost, 0::numeric as adj_cost, 0::numeric as opex, 0::numeric as stock_buy,
         0::numeric as income, null::int as category_id
  from inventory_moves m join inventory_items i on i.id = m.item_id left join orders o on o.id = m.order_id
  where m.kind = 'sold' and m.voided_at is null and (o.id is null or o.voided_at is null)
  union all
  -- gifts / samples (at cost)
  select (coalesce(o.created_at, m.created_at) at time zone 'Africa/Cairo')::date, 'kept', o.event_id, o.source_id, null,
         m.item_id, coalesce(o.staff_id, m.staff_id), false, m.qty, 0, 0, 0,
         round(m.qty * coalesce(m.cost_per_piece, i.cost_per_piece), 2), 0, 0, 0, 0, null
  from inventory_moves m join inventory_items i on i.id = m.item_id left join orders o on o.id = m.order_id
  where m.kind = 'kept' and m.voided_at is null and (o.id is null or o.voided_at is null)
  union all
  -- stock adjustments (loss = positive cost, found = negative)
  select (a.created_at at time zone 'Africa/Cairo')::date, 'adjustment', null, null, null, a.item_id, a.created_by, false,
         0, 0, 0, 0, 0, round(-a.qty * a.cost_per_piece, 2), 0, 0, 0, null
  from stock_adjustments a where a.voided_at is null
  union all
  -- expenses (Stock category = buying caps; the rest = operating)
  select e.expense_date, 'expense', e.event_id, null, e.pay_method_id, null, e.created_by, false,
         0, 0, 0, 0, 0, 0,
         case when c.is_stock then 0 else e.amount end,
         case when c.is_stock then e.amount else 0 end, 0, e.category_id
  from expenses e join money_categories c on c.id = e.category_id where e.voided_at is null
  union all
  -- other income
  select x.income_date, 'income', x.event_id, null, x.pay_method_id, null, x.created_by, false,
         0, 0, 0, 0, 0, 0, 0, 0, x.amount, x.category_id
  from other_income x where x.voided_at is null;

create or replace function public.hq_summary(p_from date default null, p_to date default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare v json;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  with l as (select * from hq_v_ledger),
  p as (select * from l where (p_from is null or day >= p_from) and (p_to is null or day <= p_to)),
  tot as (
    select coalesce(sum(gross), 0) gross, coalesce(sum(net), 0) net, coalesce(sum(gross - net), 0) discounts,
           coalesce(sum(units) filter (where kind = 'sale'), 0) units,
           coalesce(sum(cogs), 0) cogs, coalesce(sum(kept_cost), 0) kept_cost, coalesce(sum(adj_cost), 0) adj_cost,
           coalesce(sum(opex), 0) opex, coalesce(sum(stock_buy), 0) stock_buy, coalesce(sum(income), 0) income,
           coalesce(sum(gross - net) filter (where with_promo), 0) promo_discounts
    from p),
  orders_n as (
    select count(*) n from orders o
    where o.kind = 'sold' and o.voided_at is null
      and (p_from is null or (o.created_at at time zone 'Africa/Cairo')::date >= p_from)
      and (p_to   is null or (o.created_at at time zone 'Africa/Cairo')::date <= p_to)),
  alltime as (
    select coalesce(sum(net + income - cogs - kept_cost - adj_cost - opex), 0) real_profit,
           coalesce(sum(net + income - opex - stock_buy), 0) cash_profit,
           coalesce(sum(net), 0) net
    from l)
  select json_build_object(
    'status', 'ok',
    'period', json_build_object('from', p_from, 'to', p_to),
    'totals', (select json_build_object(
        'gross_sales', gross, 'discounts', discounts, 'net_sales', net, 'units_sold', units,
        'orders', (select n from orders_n),
        'avg_order', case when (select n from orders_n) > 0 then round(net / (select n from orders_n), 2) end,
        'cost_of_caps_sold', cogs, 'gifts_cost', kept_cost, 'adjustments_cost', adj_cost,
        'operating_expenses', opex, 'stock_purchases', stock_buy, 'other_income', income,
        'gross_margin_pct', case when net > 0 then round((net - cogs) / net * 100, 1) end,
        'real_profit', net + income - cogs - kept_cost - adj_cost - opex,
        'cash_profit', net + income - opex - stock_buy,
        'promo_discounts', promo_discounts) from tot),
    'all_time', (select row_to_json(alltime) from alltime),
    'cash_by_method', (
      select json_agg(json_build_object('id', pm.id, 'name', pm.name, 'opening', pm.opening_balance,
               'expected', hq_expected_balance(pm.id),
               'last_count', (select json_build_object('counted', c.counted, 'difference', c.difference, 'at', c.counted_at)
                              from cash_counts c where c.pay_method_id = pm.id order by c.counted_at desc limit 1))
             order by pm.sort, pm.id)
      from payment_methods pm where pm.archived_at is null),
    'sales_without_method', (select coalesce(sum(net), 0) from l where kind = 'sale' and pay_method_id is null),
    'by_day', (select coalesce(json_agg(json_build_object('day', day, 'net_sales', net, 'units', units) order by day), '[]'::json)
               from (select day, sum(net) net, sum(units) filter (where kind = 'sale') units from p group by day) d),
    'by_month', (select coalesce(json_agg(json_build_object('month', to_char(m, 'YYYY-MM'), 'net_sales', net,
                                   'real_profit', real_p, 'cash_profit', cash_p) order by m), '[]'::json)
                 from (select date_trunc('month', day)::date m, sum(net) net,
                              sum(net + income - cogs - kept_cost - adj_cost - opex) real_p,
                              sum(net + income - opex - stock_buy) cash_p
                       from p group by 1) x),
    'by_source', (select coalesce(json_agg(json_build_object('source', coalesce(s.name, 'Not set'), 'net_sales', net, 'units', units)
                                           order by net desc), '[]'::json)
                  from (select source_id, sum(net) net, sum(units) units from p where kind = 'sale' group by 1) x
                  left join sources s on s.id = x.source_id),
    'by_event', (select coalesce(json_agg(json_build_object('event_id', e.id, 'event', e.name, 'net_sales', net,
                                    'cost_of_caps_sold', cogs, 'expenses', opex + stock_buy, 'other_income', income,
                                    'real_profit', net + income - cogs - kept_cost - opex) order by e.starts_on desc nulls last), '[]'::json)
                 from (select event_id, sum(net) net, sum(cogs) cogs, sum(kept_cost) kept_cost, sum(opex) opex,
                              sum(stock_buy) stock_buy, sum(income) income
                       from p where event_id is not null group by 1) x join events e on e.id = x.event_id),
    'by_category', (select coalesce(json_agg(json_build_object('category', c.name, 'kind', c.kind, 'amount', amount,
                                       'color', c.color) order by amount desc), '[]'::json)
                    from (select category_id, sum(opex + stock_buy + income) amount from p
                          where category_id is not null group by 1) x join money_categories c on c.id = x.category_id),
    'by_payment_method', (select coalesce(json_agg(json_build_object('method', coalesce(pm.name, 'Not set'), 'net_sales', net)
                                                   order by net desc), '[]'::json)
                          from (select pay_method_id, sum(net) net from p where kind = 'sale' group by 1) x
                          left join payment_methods pm on pm.id = x.pay_method_id),
    'caps', (select coalesce(json_agg(json_build_object('id', i.id, 'name', i.name, 'color', i.color,
                               'left', hq_stock_left(i.id), 'total', hq_stock_total(i.id),
                               'low', hq_stock_left(i.id) <= i.low_stock_at,
                               'cost_per_piece', round(i.cost_per_piece, 2), 'stock_value', round(hq_stock_left(i.id) * i.cost_per_piece, 2),
                               'units_sold', coalesce(x.units, 0), 'net_sales', coalesce(x.net, 0),
                               'cost_of_caps_sold', coalesce(x.cogs, 0), 'margin', coalesce(x.net - x.cogs, 0))
                             order by i.sort, i.id), '[]'::json)
             from inventory_items i
             left join (select item_id, sum(units) units, sum(net) net, sum(cogs) cogs from p where kind = 'sale' group by 1) x
               on x.item_id = i.id
             where i.archived_at is null),
    'staff', (select coalesce(json_agg(json_build_object('member', coalesce(pr.display_name, 'Stand PIN (old page)'),
                                'net_sales', net, 'units', units) order by net desc), '[]'::json)
              from (select staff_id, sum(net) net, sum(units) units from p where kind = 'sale' group by 1) x
              left join profiles pr on pr.id = x.staff_id),
    'promo', json_build_object(
        'codes_won', (select count(*) from promo_codes where claimed_at is not null),
        'codes_used', (select count(*) from promo_codes where redeemed_at is not null),
        'discounts_given', (select promo_discounts from tot)),
    'partners', (select coalesce(json_agg(json_build_object('member_id', pr.id, 'member', pr.display_name,
                    'put_in', put_in, 'paid_out_of_pocket', pocket, 'received_back', back,
                    'profit_shares', shares, 'owed_now', put_in + pocket - back) order by pr.display_name), '[]'::json)
                 from profiles pr
                 cross join lateral (select
                   coalesce((select sum(amount) from partner_moves where member_id = pr.id and kind = 'money_in'     and voided_at is null), 0) put_in,
                   coalesce((select sum(amount) from expenses      where paid_by   = pr.id                           and voided_at is null), 0) pocket,
                   coalesce((select sum(amount) from partner_moves where member_id = pr.id and kind = 'pay_back'     and voided_at is null), 0) back,
                   coalesce((select sum(amount) from partner_moves where member_id = pr.id and kind = 'profit_share' and voided_at is null), 0) shares) b
                 where pr.is_partner or put_in + pocket + back + shares > 0),
    'pipeline', (select json_build_object(
        'open_leads', count(*) filter (where s.outcome = 'open'),
        'open_value', coalesce(sum(l2.quoted_value) filter (where s.outcome = 'open'), 0),
        'won', count(*) filter (where s.outcome = 'won'),
        'lost', count(*) filter (where s.outcome = 'lost'),
        'win_rate_pct', case when count(*) filter (where s.outcome <> 'open') > 0
                             then round(100.0 * count(*) filter (where s.outcome = 'won') / count(*) filter (where s.outcome <> 'open'), 1) end,
        'overdue_follow_ups', count(*) filter (where s.outcome = 'open' and l2.follow_up_on < (now() at time zone 'Africa/Cairo')::date))
      from leads l2 join pipeline_stages s on s.id = l2.stage_id),
    'recent_activity', (select coalesce(json_agg(json_build_object('at', a.at, 'member', coalesce(pr.display_name, 'System / PIN page'),
                            'action', a.action, 'table', a.table_name, 'row_id', a.row_id) order by a.at desc), '[]'::json)
                        from (select * from activity_log order by at desc limit 10) a left join profiles pr on pr.id = a.actor)
  ) into v;
  return v;
end $$;

-- Monthly P&L rows for the Reports page / CSV
create or replace function public.hq_pnl(p_from date default null, p_to date default null) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  return json_build_object('status', 'ok', 'rows', coalesce((
    select json_agg(json_build_object(
      'month', to_char(m, 'YYYY-MM'), 'gross_sales', gross, 'discounts', gross - net, 'net_sales', net,
      'cost_of_caps_sold', cogs, 'gross_margin', net - cogs, 'gifts_cost', kept_cost, 'adjustments_cost', adj_cost,
      'operating_expenses', opex, 'stock_purchases', stock_buy, 'other_income', income,
      'real_profit', net + income - cogs - kept_cost - adj_cost - opex,
      'cash_profit', net + income - opex - stock_buy) order by m)
    from (select date_trunc('month', day)::date m, sum(gross) gross, sum(net) net, sum(cogs) cogs,
                 sum(kept_cost) kept_cost, sum(adj_cost) adj_cost, sum(opex) opex, sum(stock_buy) stock_buy,
                 sum(income) income
          from hq_v_ledger
          where (p_from is null or day >= p_from) and (p_to is null or day <= p_to)
          group by 1) x), '[]'::json));
end $$;

-- =====================================================================
-- 14) THE OLD /inventory PIN PAGE: same signatures, now on the shared
--     stock math (restocks counted, voided entries ignored, undo = void).
--     "start_qty" sent to the page = total stock ever in (start + restocks).
-- =====================================================================
create or replace function public.inv_state(p_pin text)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  return json_build_object(
    'status', 'ok',
    'items', coalesce((
      select json_agg(x order by x.sort, x.id) from (
        select i.id, i.name, hq_stock_total(i.id) as start_qty, i.price, i.sort, i.color,
               coalesce(sum(m.qty) filter (where m.kind = 'sold'), 0)           as sold,
               coalesce(sum(m.qty) filter (where m.kind = 'kept'), 0)           as kept,
               coalesce(sum(m.qty * m.price) filter (where m.kind = 'sold'), 0) as revenue
        from inventory_items i
        left join inventory_moves m on m.item_id = i.id and m.voided_at is null
        where i.archived_at is null
        group by i.id
      ) x), '[]'::json),
    'moves', coalesce((
      select json_agg(json_build_object(
               'id', m.id, 'item_id', m.item_id, 'item', i.name, 'color', i.color, 'kind', m.kind,
               'qty', m.qty, 'price', m.price, 'note', coalesce(m.note, o.note), 'created_at', m.created_at)
             order by m.created_at desc, m.id desc)
      from inventory_moves m join inventory_items i on i.id = m.item_id left join orders o on o.id = m.order_id
      where m.voided_at is null), '[]'::json)
  );
end $$;

create or replace function public.inv_add(p_pin text, p_item int, p_kind text, p_qty int, p_price int, p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare it inventory_items; v_left int;
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  if coalesce(p_kind, '') not in ('sold', 'kept') or coalesce(p_qty, 0) < 1 or p_qty > 1000
     or coalesce(p_price, 0) < 0 then
    return json_build_object('status', 'invalid');
  end if;
  select * into it from inventory_items where id = p_item and archived_at is null for update;
  if not found then return json_build_object('status', 'invalid'); end if;
  v_left := hq_stock_left(p_item);
  if p_qty > v_left then
    return json_build_object('status', 'not_enough', 'left', v_left);
  end if;
  insert into inventory_moves (item_id, kind, qty, price, list_price, cost_per_piece, note)
  values (p_item, p_kind, p_qty,
          case when p_kind = 'sold' then coalesce(p_price, it.price) end,
          it.price, it.cost_per_piece,
          nullif(left(btrim(coalesce(p_note, '')), 500), ''));
  return json_build_object('status', 'ok');
end $$;

create or replace function public.inv_delete(p_pin text, p_move bigint)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  update inventory_moves set voided_at = now(), void_reason = 'Undone on the old /inventory page'
   where id = p_move and voided_at is null and order_id is null;
  if not found then return json_build_object('status', 'not_found'); end if;
  return json_build_object('status', 'ok');
end $$;

create or replace function public.inv_update_item(p_pin text, p_item int, p_name text, p_price int, p_start_qty int,
                                                  p_color text)
returns json language plpgsql security definer set search_path = public as $$
declare v_used int; v_extra int;
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 60
     or coalesce(p_price, -1) < 0 or coalesce(p_start_qty, -1) < 0
     or coalesce(p_color, '') !~ '^#[0-9A-Fa-f]{6}$' then
    return json_build_object('status', 'invalid');
  end if;
  perform 1 from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'invalid'); end if;
  v_used  := hq_stock_used(p_item);
  v_extra := hq_stock_total(p_item) - (select start_qty from inventory_items where id = p_item);  -- restocks ± adjustments
  if p_start_qty < v_used then
    return json_build_object('status', 'below_used', 'used', v_used);
  end if;
  if p_start_qty - v_extra < 0 then
    return json_build_object('status', 'invalid');
  end if;
  update inventory_items set name = btrim(p_name), price = p_price, start_qty = p_start_qty - v_extra,
                             color = upper(p_color) where id = p_item;
  return json_build_object('status', 'ok');
end $$;

-- =====================================================================
-- 15) SECURITY: row-level security + who may call what
-- =====================================================================
-- Every HQ table: RLS on, nothing for the public key, admins only for direct
-- reads/writes. Staff touch NOTHING directly: they only use hq_cashier_state,
-- hq_sell, hq_void_order, hq_me, hq_password_changed.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'payment_methods', 'sources', 'events', 'money_categories', 'tags', 'taggings', 'orders',
    'stock_restocks', 'stock_adjustments', 'expenses', 'other_income', 'partner_moves', 'cash_counts',
    'pipelines', 'pipeline_stages', 'leads', 'lead_activities', 'activity_log', 'login_attempts',
    'inventory_items', 'inventory_moves']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('drop policy if exists hq_admin_select on public.%I', t);
    execute format('drop policy if exists hq_admin_insert on public.%I', t);
    execute format('drop policy if exists hq_admin_update on public.%I', t);
    execute format('drop policy if exists hq_admin_delete on public.%I', t);
  end loop;

  -- admins can READ these directly (lists, reports, Table-like screens)
  foreach t in array array[
    'profiles', 'payment_methods', 'sources', 'events', 'money_categories', 'tags', 'taggings', 'orders',
    'stock_restocks', 'stock_adjustments', 'expenses', 'other_income', 'partner_moves', 'cash_counts',
    'pipelines', 'pipeline_stages', 'leads', 'lead_activities', 'activity_log', 'inventory_items', 'inventory_moves']
  loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy hq_admin_select on public.%I for select to authenticated using (public.hq_is_admin())', t);
  end loop;

  -- admins can ADD and EDIT these directly (no delete: archive or void instead)
  foreach t in array array[
    'payment_methods', 'sources', 'events', 'money_categories', 'tags', 'taggings', 'expenses', 'other_income',
    'partner_moves', 'pipelines', 'pipeline_stages', 'leads', 'lead_activities', 'inventory_items']
  loop
    execute format('grant insert, update on public.%I to authenticated', t);
    execute format('create policy hq_admin_insert on public.%I for insert to authenticated with check (public.hq_is_admin())', t);
    execute format('create policy hq_admin_update on public.%I for update to authenticated using (public.hq_is_admin()) with check (public.hq_is_admin())', t);
  end loop;

  -- the only real deletes: removing a tag from something, an empty stage
  foreach t in array array['taggings', 'pipeline_stages'] loop
    execute format('grant delete on public.%I to authenticated', t);
    execute format('create policy hq_admin_delete on public.%I for delete to authenticated using (public.hq_is_admin())', t);
  end loop;
end $$;

-- every member can read their own profile row
drop policy if exists hq_self_select on public.profiles;
create policy hq_self_select on public.profiles for select to authenticated using (id = auth.uid());

-- id counters for direct inserts
grant usage, select on all sequences in schema public to authenticated;
revoke usage, select on all sequences in schema public from anon;

-- the ledger view is internal (hq_summary reads it)
revoke all on public.hq_v_ledger from anon, authenticated;

-- functions: Supabase lets everyone call new functions by default, so lock each one down
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'hq\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- signed-in members (each function checks admin/staff itself)
grant execute on function public.hq_me()                                to authenticated;
grant execute on function public.hq_password_changed()                  to authenticated;
grant execute on function public.hq_cashier_state()                     to authenticated;
grant execute on function public.hq_sell(text, jsonb, int, int, int, text, int[], text, text, text, bigint) to authenticated;
grant execute on function public.hq_void_order(bigint, text)            to authenticated;
grant execute on function public.hq_void_move(bigint, text)             to authenticated;
grant execute on function public.hq_label_sale(bigint, int, int, int, text, text, int[]) to authenticated;
grant execute on function public.hq_set_member(uuid, text, text, text[], boolean, boolean) to authenticated;
grant execute on function public.hq_set_opening_cost(int, numeric)      to authenticated;
grant execute on function public.hq_restock(int, int, numeric, int, uuid, text, date, text, text, int[]) to authenticated;
grant execute on function public.hq_void_restock(bigint, text)          to authenticated;
grant execute on function public.hq_adjust_stock(int, int, text, text)  to authenticated;
grant execute on function public.hq_void_adjustment(bigint, text)       to authenticated;
grant execute on function public.hq_count_cash(int, numeric, text)      to authenticated;
grant execute on function public.hq_summary(date, date)                 to authenticated;
grant execute on function public.hq_pnl(date, date)                     to authenticated;
grant execute on function public.hq_stock_left(int)                     to authenticated;
-- RLS policies call these
grant execute on function public.hq_is_admin()  to authenticated;
grant execute on function public.hq_is_member() to authenticated;
grant execute on function public.hq_role()      to authenticated;
-- HQ's server only (secret key)
grant execute on function public.hq_auth_attempt(text, boolean, uuid) to service_role;
grant execute on function public.hq_auth_locked(text)                to service_role;

-- =====================================================================
-- 16) STARTING LISTS (only added if missing; rename them later in Settings)
-- =====================================================================
insert into public.payment_methods (name, sort) values
  ('Cash', 1), ('InstaPay', 2), ('Vodafone Cash', 3), ('Orange Cash', 4), ('Visa', 5)
on conflict do nothing;

insert into public.sources (name, needs_event, sort) values
  ('Event', true, 1), ('Online shop', false, 2), ('Instagram', false, 3), ('Special order', false, 4)
on conflict do nothing;

insert into public.events (name, starts_on, ends_on, location, status)
select 'MUST Winter Festival', date '2026-12-13', date '2026-12-15', 'MUST campus', 'done'
where not exists (select 1 from public.events where lower(name) = 'must winter festival');

insert into public.money_categories (kind, name, color, is_stock, sort) values
  ('expense', 'Stock',     '#23427D', true,  1),
  ('expense', 'Printing',  '#A6CFD5', false, 2),
  ('expense', 'Packaging', '#FCFC62', false, 3),
  ('expense', 'Booth fee', '#F49AC1', false, 4),
  ('expense', 'Ads',       '#7B4BB7', false, 5),
  ('expense', 'Transport', '#6B7A3A', false, 6),
  ('expense', 'Tools',     '#8A8D91', false, 7),
  ('expense', 'Other',     '#070707', false, 8),
  ('income',  'Sponsor',   '#2F5FB3', false, 1),
  ('income',  'Collab',    '#F49AC1', false, 2),
  ('income',  'Other',     '#8A8D91', false, 3)
on conflict do nothing;

insert into public.tags (name, color) values
  ('Repeat customer', '#2F5FB3'), ('Influencer', '#7B4BB7'), ('Bulk', '#6B7A3A'), ('Gift', '#F49AC1')
on conflict do nothing;

insert into public.pipelines (name, sort)
select 'Special orders', 1 where not exists (select 1 from public.pipelines where lower(name) = 'special orders');

insert into public.pipeline_stages (pipeline_id, name, color, sort, outcome)
select p.id, s.name, s.color, s.sort, s.outcome
from public.pipelines p
cross join (values ('New request', '#A6CFD5', 1, 'open'), ('Contacted', '#A6CFD5', 2, 'open'),
                   ('Quote sent', '#FCFC62', 3, 'open'), ('Deposit paid', '#FCFC62', 4, 'open'),
                   ('In production', '#23427D', 5, 'open'), ('Won', '#2E8B57', 6, 'won'),
                   ('Lost', '#B23A3A', 7, 'lost')) s(name, color, sort, outcome)
where lower(p.name) = 'special orders'
  and not exists (select 1 from public.pipeline_stages x where x.pipeline_id = p.id)
on conflict do nothing;

-- Done. Check:
select 'HQ installed' as status,
       (select count(*) from public.payment_methods) as payment_methods,
       (select count(*) from public.sources)         as sources,
       (select count(*) from public.pipeline_stages) as pipeline_stages,
       (select count(*) from public.inventory_moves where voided_at is not null) as voided_entries_should_be_0;
