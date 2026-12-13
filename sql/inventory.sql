-- ===== cap'S,hit — stand inventory =====
-- Run ONCE in Supabase → SQL Editor → New query → Run.
-- Creates 2 locked tables (stock + a log of every sale/keep) and 4 functions that only
-- answer to the staff PIN. Seeds 5 caps × 12 pieces at 400 EGP with their names and colors.
-- Safe to run again (also on top of an older version): it won't duplicate caps or touch entries.

create table if not exists inventory_items (
  id         serial primary key,
  name       text not null check (char_length(name) between 1 and 60),
  start_qty  int  not null check (start_qty between 0 and 100000),
  price      int  not null default 400 check (price >= 0),          -- default price per piece, EGP
  sort       int  not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists inventory_moves (
  id         bigserial primary key,
  item_id    int  not null references inventory_items(id) on delete cascade,
  kind       text not null check (kind in ('sold', 'kept')),
  qty        int  not null check (qty between 1 and 1000),
  price      int  check (price >= 0),                               -- per piece, only for 'sold'
  note       text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists inventory_moves_item_idx on inventory_moves(item_id);

-- cap color for the little cap icon
alter table inventory_items add column if not exists color text not null default '#23427D';

-- Locked: the public key can't read or write these tables. Everything goes through the functions below.
alter table inventory_items enable row level security;
alter table inventory_moves enable row level security;
revoke all on inventory_items, inventory_moves from anon, authenticated;

-- The 5 caps: name and color
drop table if exists _caps;
create temporary table _caps (sort int, old_name text, name text, color text);
insert into _caps values
  (1, 'Cap 1', 'Blue Banana',    '#2F5FB3'),
  (2, 'Cap 2', 'Marlboro Olive', '#6B7A3A'),
  (3, 'Cap 3', 'Pink Cola',      '#F49AC1'),
  (4, 'Cap 4', 'Grey',           '#8A8D91'),
  (5, 'Cap 5', 'Purple',         '#7B4BB7');

-- Seed 5 caps × 12 pieces (only if the table is empty)
insert into inventory_items (name, start_qty, price, sort, color)
select name, 12, 400, sort, color from _caps
where not exists (select 1 from inventory_items);

-- If an older run created "Cap 1"…"Cap 5", give them their real names and colors (sales stay attached)
update inventory_items i set name = c.name, color = c.color
from _caps c where i.name = c.old_name;
drop table _caps;

-- ---------- PIN check (internal helper, not callable from the site) ----------
create or replace function inv_pin_ok(p_pin text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_pin, '') <> ''
     and exists (select 1 from app_settings where key = 'staff_pin' and value = p_pin);
$$;
revoke all on function inv_pin_ok(text) from public, anon, authenticated;

-- ---------- everything the page shows ----------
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
        left join inventory_moves m on m.item_id = i.id
        group by i.id
      ) x), '[]'::json),
    'moves', coalesce((
      select json_agg(json_build_object(
               'id', m.id, 'item_id', m.item_id, 'item', i.name, 'color', i.color, 'kind', m.kind,
               'qty', m.qty, 'price', m.price, 'note', m.note, 'created_at', m.created_at)
             order by m.created_at desc, m.id desc)
      from inventory_moves m join inventory_items i on i.id = m.item_id), '[]'::json)
  );
end $$;

-- ---------- record a sale or a keep ----------
create or replace function inv_add(p_pin text, p_item int, p_kind text, p_qty int, p_price int, p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare
  it   inventory_items;
  used int;
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  if coalesce(p_kind, '') not in ('sold', 'kept') or coalesce(p_qty, 0) < 1 or p_qty > 1000
     or coalesce(p_price, 0) < 0 then
    return json_build_object('status', 'invalid');
  end if;

  select * into it from inventory_items where id = p_item for update;   -- one writer per cap at a time
  if not found then return json_build_object('status', 'invalid'); end if;

  select coalesce(sum(qty), 0) into used from inventory_moves where item_id = p_item;
  if used + p_qty > it.start_qty then
    return json_build_object('status', 'not_enough', 'left', it.start_qty - used);
  end if;

  insert into inventory_moves (item_id, kind, qty, price, note)
  values (p_item, p_kind, p_qty,
          case when p_kind = 'sold' then coalesce(p_price, it.price) end,
          nullif(left(btrim(coalesce(p_note, '')), 500), ''));
  return json_build_object('status', 'ok');
end $$;

-- ---------- undo a mistaken entry ----------
create or replace function inv_delete(p_pin text, p_move bigint)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not inv_pin_ok(p_pin) then return json_build_object('status', 'bad_pin'); end if;
  delete from inventory_moves where id = p_move;
  if not found then return json_build_object('status', 'not_found'); end if;
  return json_build_object('status', 'ok');
end $$;

-- ---------- rename a cap / change its color, price or starting stock ----------
drop function if exists inv_update_item(text, int, text, int, int);   -- older version without colors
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
  select coalesce(sum(qty), 0) into used from inventory_moves where item_id = p_item;
  if p_start_qty < used then
    return json_build_object('status', 'below_used', 'used', used);   -- can't have less stock than already sold/kept
  end if;
  update inventory_items set name = btrim(p_name), price = p_price, start_qty = p_start_qty,
                             color = upper(p_color) where id = p_item;
  return json_build_object('status', 'ok');
end $$;

revoke all on function inv_state(text), inv_add(text, int, text, int, int, text),
                       inv_delete(text, bigint), inv_update_item(text, int, text, int, int, text) from public;
grant execute on function inv_state(text), inv_add(text, int, text, int, int, text),
                          inv_delete(text, bigint), inv_update_item(text, int, text, int, int, text) to anon, authenticated;

-- Check: should list your 5 caps
select id, name, start_qty, price, color from inventory_items order by sort, id;
