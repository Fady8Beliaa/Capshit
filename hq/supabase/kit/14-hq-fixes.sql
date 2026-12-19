-- =====================================================================
-- cap'S,hit HQ: 14 FIXES  (run right after 10-hq-install.sql + 11; safe to re-run)
-- Add-only on top of the kit. Changes no sale, cap or promo code.
--
-- 1) Sign-up safety: every new login starts INACTIVE, so a stranger who
--    finds a way to sign up can't open the Cashier. 12-hq-admins.sql
--    activates the three admins; HQ's Members screen activates the people
--    an admin adds.
-- 2) Costs: sales logged before a cap has a cost no longer stay at 0 EGP
--    forever. Setting the opening cost fixes them too.
-- 3) Restock: refused until the cap's opening cost is set (otherwise the
--    average cost would mix in 0 EGP for the caps already in stock).
-- 4) codes_won(): the real winners count for the site's
--    "🏆 X people already won" line (it's missing on live).
-- =====================================================================

-- 1) new logins start inactive until an admin switches them on
create or replace function public.hq_handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_user text; v_name text;
begin
  v_user := lower(coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(coalesce(new.email, ''), '@', 1)));
  v_user := regexp_replace(v_user, '[^a-z0-9._-]', '', 'g');
  if char_length(v_user) < 3 then v_user := 'user-' || left(new.id::text, 8); end if;
  v_name := left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), v_user), 60);
  insert into public.profiles (id, username, display_name, active)
  values (new.id, left(v_user, 30), v_name, false)
  on conflict do nothing;
  return new;
end $$;

-- 2) opening cost: also fixes entries stamped 0 while the cap had no cost yet
create or replace function public.hq_set_opening_cost(p_item int, p_cost numeric) returns json
language plpgsql security definer set search_path = public as $$
declare n int; v_old numeric;
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if p_cost is null or p_cost < 0 or p_cost > 1000000 then return json_build_object('status', 'invalid'); end if;
  select cost_per_piece into v_old from inventory_items where id = p_item for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  update inventory_items set cost_per_piece = round(p_cost, 2) where id = p_item;
  update inventory_moves set cost_per_piece = round(p_cost, 2)
   where item_id = p_item and (cost_per_piece is null or (v_old = 0 and cost_per_piece = 0));
  get diagnostics n = row_count;
  return json_build_object('status', 'ok', 'old_entries_stamped', n);
end $$;

-- 3) restock: needs the opening cost first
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
  -- the caps already in stock need their real cost first, or the new average would mix in 0 EGP
  if v_it.cost_per_piece = 0 and v_left > 0 then
    return json_build_object('status', 'set_opening_cost_first', 'left', v_left);
  end if;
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

-- 4) winners count for the site
create or replace function public.codes_won() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from promo_codes where claimed_at is not null;
$$;

-- permissions (same as the kit)
revoke all on function public.hq_handle_new_user() from public, anon, authenticated;
revoke all on function public.hq_set_opening_cost(int, numeric) from public, anon, authenticated;
revoke all on function public.hq_restock(int, int, numeric, int, uuid, text, date, text, text, int[]) from public, anon, authenticated;
grant execute on function public.hq_set_opening_cost(int, numeric) to authenticated;
grant execute on function public.hq_restock(int, int, numeric, int, uuid, text, date, text, text, int[]) to authenticated;
revoke all on function public.codes_won() from public;
grant execute on function public.codes_won() to anon, authenticated;

select 'fixes applied' as status;
