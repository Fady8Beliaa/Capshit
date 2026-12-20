-- =====================================================================
-- cap'S,hit HQ: 21 NOTIFICATIONS 🔔  (run after 20-hq-preorders.sql)
--
-- The bell in HQ's navbar. Notifications are created automatically by the
-- database, so nothing can be missed, whichever screen (or old PIN page)
-- did the action.
--
--   Everyone (admins + staff):  a cap runs LOW or SOLD OUT
--   Admins only:                new pre-order, sale voided, restock (+ voided),
--                               stock adjusted, big expense, other income,
--                               partner money, cash count that doesn't match,
--                               cap price changed, member added / role changed /
--                               deactivated, account locked after wrong passwords,
--                               special order won or lost, pre-order cancelled
--
-- Whoever did the action doesn't get notified about it (already marked read).
-- Read/unread is per member. ADD-ONLY, safe to re-run.
-- =====================================================================

do $$ begin
  if to_regclass('public.preorders') is null then
    raise exception 'Run 20-hq-preorders.sql first. Nothing changed.';
  end if;
end $$;

insert into public.app_settings (key, value) values
  ('notify_big_expense_egp', '2000')   -- expenses at or above this ping the admins
on conflict (key) do nothing;

create table if not exists public.notifications (
  id         bigserial primary key,
  kind       text not null,                      -- out_of_stock, low_stock, preorder_new, sale_voided, ...
  severity   text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  title      text not null,
  body       text,
  link       text,                               -- where the app should go: 'stock/4', 'preorders/12', 'money/expenses/9'
  audience   text not null default 'admins' check (audience in ('admins', 'all')),
  actor      uuid references public.profiles(id),
  dedupe_key text,
  created_at timestamptz not null default now()
);
create index if not exists notifications_created_idx on public.notifications (created_at desc);
create index if not exists notifications_dedupe_idx  on public.notifications (dedupe_key, created_at desc);

create table if not exists public.notification_reads (
  notification_id bigint not null references public.notifications(id) on delete cascade,
  user_id         uuid   not null references public.profiles(id),
  read_at         timestamptz not null default now(),
  primary key (notification_id, user_id)
);

-- ---------------------------------------------------------------------
-- Core: create one notification (skips duplicates of the same key within 6 h)
-- ---------------------------------------------------------------------
create or replace function public.hq_notify(
  p_kind text, p_severity text, p_title text, p_body text default null, p_link text default null,
  p_audience text default 'admins', p_dedupe_key text default null
) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_actor uuid := (select id from profiles where id = auth.uid());
begin
  if p_dedupe_key is not null and exists (
       select 1 from notifications where dedupe_key = p_dedupe_key and created_at > now() - interval '6 hours') then
    return null;
  end if;
  insert into notifications (kind, severity, title, body, link, audience, actor, dedupe_key)
  values (p_kind, p_severity, left(p_title, 140), left(p_body, 500), p_link, p_audience, v_actor, p_dedupe_key)
  returning id into v_id;
  if v_actor is not null then
    insert into notification_reads (notification_id, user_id) values (v_id, v_actor) on conflict do nothing;
  end if;
  return v_id;
end $$;

create or replace function public.hq_egp(p numeric) returns text
language sql immutable as $$ select to_char(p, 'FM999,999,990') || ' EGP' $$;

-- Low / sold-out: fires only when a cap CROSSES the line (prev → now)
create or replace function public.hq_stock_alert(p_item int, p_prev int, p_now int) returns void
language plpgsql security definer set search_path = public as $$
declare it inventory_items%rowtype;
begin
  select * into it from inventory_items where id = p_item;
  if not found or it.shop_status = 'coming_soon' then return; end if;
  if p_prev > 0 and p_now <= 0 then
    perform hq_notify('out_of_stock', 'critical', it.name || ' is SOLD OUT', 'Restock it or hide it from the shop.',
                      'stock/' || it.id, 'all', 'out:' || it.id || ':' || p_prev);
  elsif p_prev > it.low_stock_at and p_now <= it.low_stock_at and p_now > 0 then
    perform hq_notify('low_stock', 'warning', it.name || ': only ' || p_now || ' left', 'Low-stock alert is set at ' || it.low_stock_at || '.',
                      'stock/' || it.id, 'all', 'low:' || it.id || ':' || p_now);
  elsif p_prev <= 0 and p_now > 0 then
    perform hq_notify('back_in_stock', 'info', it.name || ' is back in stock (' || p_now || ')', null,
                      'stock/' || it.id, 'all', null);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
-- sales / keeps (HQ cashier AND the old /inventory page)
create or replace function public.hq_n_moves() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_now int; v_name text;
begin
  v_now := hq_stock_left(new.item_id);
  if tg_op = 'INSERT' and new.voided_at is null then
    perform hq_stock_alert(new.item_id, v_now + new.qty, v_now);
  elsif tg_op = 'UPDATE' and old.voided_at is null and new.voided_at is not null then
    perform hq_stock_alert(new.item_id, v_now - new.qty, v_now);
    -- one notification per voided ORDER (not per line); old PIN-page entries have no order
    if new.order_id is null or new.id = (select min(id) from inventory_moves where order_id = new.order_id) then
      select coalesce(display_name, 'Old /inventory page') into v_name from profiles where id = new.voided_by;
      perform hq_notify('sale_voided', 'warning',
        coalesce(v_name, 'Old /inventory page') || ' voided a ' || case when new.kind = 'sold' then 'sale' else 'keep' end,
        coalesce((select string_agg(m.qty || '× ' || i.name, ', ') from inventory_moves m join inventory_items i on i.id = m.item_id
                  where (new.order_id is not null and m.order_id = new.order_id) or m.id = new.id), '')
          || case when new.kind = 'sold' then ' · ' || hq_egp(coalesce((select sum(qty * price) from inventory_moves
                     where (new.order_id is not null and order_id = new.order_id) or id = new.id), 0)) else '' end
          || coalesce(' · "' || new.void_reason || '"', ''),
        'sales/' || coalesce(new.order_id::text, 'move-' || new.id), 'admins', null);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists hq_n_moves on public.inventory_moves;
create trigger hq_n_moves after insert or update of voided_at on public.inventory_moves
  for each row execute function public.hq_n_moves();

create or replace function public.hq_n_restocks() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_now int := hq_stock_left(new.item_id); v_name text := (select name from inventory_items where id = new.item_id);
begin
  if tg_op = 'INSERT' then
    perform hq_stock_alert(new.item_id, v_now - new.qty, v_now);
    perform hq_notify('restock', 'info', 'Restocked +' || new.qty || ' ' || v_name,
                      'at ' || hq_egp(new.cost_per_piece) || ' each · ' || hq_egp(new.qty * new.cost_per_piece) || ' total',
                      'stock/' || new.item_id, 'admins', null);
  elsif old.voided_at is null and new.voided_at is not null then
    perform hq_stock_alert(new.item_id, v_now + new.qty, v_now);
    perform hq_notify('restock_voided', 'warning', 'Restock voided: −' || new.qty || ' ' || v_name,
                      coalesce('"' || new.void_reason || '"', null), 'stock/' || new.item_id, 'admins', null);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_restocks on public.stock_restocks;
create trigger hq_n_restocks after insert or update of voided_at on public.stock_restocks
  for each row execute function public.hq_n_restocks();

create or replace function public.hq_n_adjust() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_now int := hq_stock_left(new.item_id); v_name text := (select name from inventory_items where id = new.item_id);
begin
  if tg_op = 'INSERT' then
    perform hq_stock_alert(new.item_id, v_now - new.qty, v_now);
    perform hq_notify('stock_adjusted', 'warning',
      'Stock adjusted: ' || case when new.qty > 0 then '+' else '' end || new.qty || ' ' || v_name,
      '"' || new.reason || '"', 'stock/' || new.item_id, 'admins', null);
  elsif old.voided_at is null and new.voided_at is not null then
    perform hq_stock_alert(new.item_id, v_now + new.qty, v_now);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_adjust on public.stock_adjustments;
create trigger hq_n_adjust after insert or update of voided_at on public.stock_adjustments
  for each row execute function public.hq_n_adjust();

create or replace function public.hq_n_expenses() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cat text := (select name from money_categories where id = new.category_id);
        v_min numeric := coalesce(nullif((select value from app_settings where key = 'notify_big_expense_egp'), '')::numeric, 2000);
begin
  if new.restock_id is not null then return null; end if;          -- restocks have their own notification
  if tg_op = 'INSERT' and new.amount >= v_min then
    perform hq_notify('big_expense', 'warning', 'Big expense: ' || hq_egp(new.amount) || ' · ' || v_cat,
      coalesce(new.note, '') || case when new.paid_by is not null
        then ' (paid by ' || (select display_name from profiles where id = new.paid_by) || ', out of pocket)' else '' end,
      'money/expenses/' || new.id, 'admins', null);
  elsif tg_op = 'UPDATE' and old.voided_at is null and new.voided_at is not null then
    perform hq_notify('expense_voided', 'info', 'Expense voided: ' || hq_egp(new.amount) || ' · ' || v_cat,
      coalesce('"' || new.void_reason || '"', null), 'money/expenses/' || new.id, 'admins', null);
  elsif tg_op = 'UPDATE' and new.amount <> old.amount then
    perform hq_notify('expense_edited', 'warning', 'Expense changed: ' || hq_egp(old.amount) || ' → ' || hq_egp(new.amount),
      v_cat, 'money/expenses/' || new.id, 'admins', null);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_expenses on public.expenses;
create trigger hq_n_expenses after insert or update on public.expenses
  for each row execute function public.hq_n_expenses();

create or replace function public.hq_n_income() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform hq_notify('income', 'info', 'Money in: ' || hq_egp(new.amount) || ' · ' ||
                    (select name from money_categories where id = new.category_id), new.note,
                    'money/income/' || new.id, 'admins', null);
  return null;
end $$;
drop trigger if exists hq_n_income on public.other_income;
create trigger hq_n_income after insert on public.other_income
  for each row execute function public.hq_n_income();

create or replace function public.hq_n_partner() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_who text := (select display_name from profiles where id = new.member_id);
begin
  perform hq_notify('partner_money', 'info',
    case new.kind when 'money_in' then v_who || ' put in ' || hq_egp(new.amount)
                  when 'pay_back' then v_who || ' was paid back ' || hq_egp(new.amount)
                  else v_who || ' took a profit share of ' || hq_egp(new.amount) end,
    new.note, 'money/partners', 'admins', null);
  return null;
end $$;
drop trigger if exists hq_n_partner on public.partner_moves;
create trigger hq_n_partner after insert on public.partner_moves
  for each row execute function public.hq_n_partner();

create or replace function public.hq_n_cash() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.difference <> 0 then
    perform hq_notify('cash_mismatch', 'critical',
      (select name from payment_methods where id = new.pay_method_id) || ' count is off by ' ||
        case when new.difference > 0 then '+' else '−' end || hq_egp(abs(new.difference)),
      'Counted ' || hq_egp(new.counted) || ', expected ' || hq_egp(new.expected), 'money/cash', 'admins', null);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_cash on public.cash_counts;
create trigger hq_n_cash after insert on public.cash_counts
  for each row execute function public.hq_n_cash();

create or replace function public.hq_n_items() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.price <> old.price then
    perform hq_notify('price_changed', 'warning', new.name || ' price: ' || hq_egp(old.price) || ' → ' || hq_egp(new.price),
                      null, 'stock/' || new.id, 'admins', null);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_items on public.inventory_items;
create trigger hq_n_items after update of price on public.inventory_items
  for each row execute function public.hq_n_items();

create or replace function public.hq_n_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform hq_notify('member_added', 'info', 'New member: ' || new.username, 'Starts as staff.', 'members', 'admins', null);
  elsif new.role <> old.role then
    perform hq_notify('member_role', 'warning', new.display_name || ' is now ' || new.role, null, 'members', 'admins', null);
  elsif new.active <> old.active then
    perform hq_notify('member_active', 'warning', new.display_name || case when new.active then ' was re-activated' else ' was deactivated' end,
                      null, 'members', 'admins', null);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_profiles on public.profiles;
create trigger hq_n_profiles after insert or update of role, active on public.profiles
  for each row execute function public.hq_n_profiles();

create or replace function public.hq_n_login() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not new.ok and hq_auth_locked(new.username) then
    perform hq_notify('account_locked', 'critical', 'Account "' || new.username || '" locked for 15 min',
                      '5 wrong passwords in a row.', 'activity', 'admins', 'locked:' || new.username);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_login on public.login_attempts;
create trigger hq_n_login after insert on public.login_attempts
  for each row execute function public.hq_n_login();

create or replace function public.hq_n_preorders() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform hq_notify('preorder_new', 'info', 'New pre-order ' || new.ref || ' · ' || new.name,
                      coalesce(new.instagram || ' · ', '') || new.phone || coalesce(' · code ' || new.promo_code, ''),
                      'preorders/' || new.id, 'admins', null);
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform hq_notify('preorder_cancelled', 'info', 'Pre-order ' || new.ref || ' cancelled',
                      coalesce('"' || new.cancel_reason || '"', null), 'preorders/' || new.id, 'admins', null);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_preorders on public.preorders;
create trigger hq_n_preorders after insert or update of status on public.preorders
  for each row execute function public.hq_n_preorders();

-- the website inserts lines after the pre-order: put the caps into the body
create or replace function public.hq_n_preorder_lines() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update notifications n set body = coalesce(
    (select string_agg(l.qty || '× ' || i.name, ', ' order by l.id) from preorder_lines l join inventory_items i on i.id = l.item_id
      where l.preorder_id = new.preorder_id), '') || ' · ' || coalesce(n.body, '')
  where n.kind = 'preorder_new' and n.link = 'preorders/' || new.preorder_id
    and n.body not like '%×%';
  return null;
end $$;
drop trigger if exists hq_n_preorder_lines on public.preorder_lines;
create trigger hq_n_preorder_lines after insert on public.preorder_lines
  for each row execute function public.hq_n_preorder_lines();

create or replace function public.hq_n_leads() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_out text := (select outcome from pipeline_stages where id = new.stage_id);
begin
  if v_out in ('won', 'lost') then
    perform hq_notify('lead_' || v_out, 'info',
      'Special order ' || v_out || ': ' || new.name || coalesce(' · ' || hq_egp(new.quoted_value), ''),
      case when v_out = 'lost' then coalesce('"' || new.lost_reason || '"', null) end,
      'pipeline/' || new.id, 'admins', null);
  end if;
  return null;
end $$;
drop trigger if exists hq_n_leads on public.leads;
create trigger hq_n_leads after update of stage_id on public.leads
  for each row when (old.stage_id is distinct from new.stage_id)
  execute function public.hq_n_leads();

-- ---------------------------------------------------------------------
-- The bell: list + unread count, mark as read
-- ---------------------------------------------------------------------
create or replace function public.hq_notifications(p_limit int default 50, p_unread_only boolean default false) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := hq_is_admin(); v_uid uuid := auth.uid();
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  return json_build_object('status', 'ok',
    'unread', (select count(*) from notifications n
               where (v_admin or n.audience = 'all') and n.created_at > now() - interval '60 days'
                 and not exists (select 1 from notification_reads r where r.notification_id = n.id and r.user_id = v_uid)),
    'items', coalesce((select json_agg(x order by x.created_at desc) from (
        select n.id, n.kind, n.severity, n.title, n.body, n.link, n.created_at,
               coalesce(p.display_name, 'System') as actor,
               exists (select 1 from notification_reads r where r.notification_id = n.id and r.user_id = v_uid) as read
        from notifications n left join profiles p on p.id = n.actor
        where (v_admin or n.audience = 'all')
          and (not p_unread_only or not exists (select 1 from notification_reads r where r.notification_id = n.id and r.user_id = v_uid))
        order by n.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200))) x), '[]'::json));
end $$;

-- p_ids = null → mark everything I can see as read
create or replace function public.hq_notifications_read(p_ids bigint[] default null) returns json
language plpgsql security definer set search_path = public as $$
declare v_admin boolean := hq_is_admin(); n int;
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  insert into notification_reads (notification_id, user_id)
  select id, auth.uid() from notifications
  where (v_admin or audience = 'all') and (p_ids is null or id = any(p_ids))
  on conflict do nothing;
  get diagnostics n = row_count;
  return json_build_object('status', 'ok', 'marked', n);
end $$;

-- ---------------------------------------------------------------------
-- Security + live updates
-- ---------------------------------------------------------------------
alter table public.notifications      enable row level security;
alter table public.notification_reads enable row level security;
revoke all on public.notifications, public.notification_reads from anon, authenticated;
grant select on public.notifications to authenticated;            -- for Supabase Realtime (the live bell)
drop policy if exists hq_notif_select on public.notifications;
create policy hq_notif_select on public.notifications for select to authenticated
  using (public.hq_is_admin() or (audience = 'all' and public.hq_is_member()));

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'hq\_n\_%' or p.proname in
              ('hq_notify', 'hq_egp', 'hq_stock_alert', 'hq_notifications', 'hq_notifications_read')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.hq_notifications(int, boolean)  to authenticated;
grant execute on function public.hq_notifications_read(bigint[]) to authenticated;

-- push new notifications to open HQ screens instantly (Supabase Realtime)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;

select 'notifications installed' as status,
       (select value from app_settings where key = 'notify_big_expense_egp') as big_expense_threshold_egp;
