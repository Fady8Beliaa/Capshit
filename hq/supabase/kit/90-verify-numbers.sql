-- =====================================================================
-- cap'S,hit: 90 VERIFY NUMBERS  (read-only, changes nothing)
--
-- Run BEFORE any migration and save the result (screenshot or copy).
-- Run AFTER: every row must be identical.
-- (Once you start voiding or restocking in HQ the numbers will move,
--  as they should. Compare right after a migration.)
--
-- It's ONE query on purpose: Supabase's SQL editor only shows the
-- result of the last query in a file.
-- =====================================================================
with caps as (
  -- same counts as HQ's stock page: voided entries don't count; left includes restocks + adjustments
  select i.id, i.sort, i.name, public.hq_stock_left(i.id) as left_,
         coalesce(sum(m.qty) filter (where m.kind = 'sold'), 0) as sold,
         coalesce(sum(m.qty) filter (where m.kind = 'kept'), 0) as kept,
         coalesce(sum(m.qty * m.price) filter (where m.kind = 'sold'), 0) as egp_in
  from public.inventory_items i left join public.inventory_moves m on m.item_id = i.id and m.voided_at is null
  group by i.id
)
select section, item, value from (
  -- 1) sales, caps, promo codes (same numbers as before)
  select 1 as s, 1 as o, '1 sales' as section, 'caps' as item, (select count(*) from public.inventory_items)::text as value
  union all select 1, 2, '1 sales', 'entries', (select count(*) from public.inventory_moves)::text
  union all select 1, 3, '1 sales', 'pieces sold', (select coalesce(sum(qty), 0) from public.inventory_moves where kind = 'sold')::text
  union all select 1, 4, '1 sales', 'pieces kept', (select coalesce(sum(qty), 0) from public.inventory_moves where kind = 'kept')::text
  union all select 1, 5, '1 sales', 'EGP in', (select coalesce(sum(qty * price), 0) from public.inventory_moves where kind = 'sold')::text
  union all select 1, 6, '1 sales', 'total stock', (select coalesce(sum(start_qty), 0) from public.inventory_items)::text
  union all select 1, 7, '1 sales', 'codes won', (select count(*) from public.promo_codes where claimed_at is not null)::text
  union all select 1, 8, '1 sales', 'codes used', (select count(*) from public.promo_codes where redeemed_at is not null)::text
  union all select 1, 9, '1 sales', 'fingerprint', md5(
    coalesce((select string_agg(concat_ws('|', id, name, start_qty, price, color), ',' order by id) from public.inventory_items), '') || '#' ||
    coalesce((select string_agg(concat_ws('|', id, item_id, kind, qty, price, note, created_at), ',' order by id) from public.inventory_moves), '') || '#' ||
    coalesce((select string_agg(concat_ws('|', code, claimed_at, phone, redeemed_at), ',' order by code) from public.promo_codes), ''))
  -- 2) per cap: sold / kept / left / EGP in
  union all select 2, sort * 1000 + id, '2 per cap', name,
         'sold ' || sold || ' · kept ' || kept || ' · left ' || left_ || ' · EGP ' || egp_in from caps
  -- 3) HQ orders, money in/out, stock
  union all select 3, 1, '3 HQ', 'orders', (select count(*) from public.orders)::text
  union all select 3, 2, '3 HQ', 'orders voided', (select count(*) from public.orders where voided_at is not null)::text
  union all select 3, 3, '3 HQ', 'pre-orders', (select count(*) from public.preorders)::text
  union all select 3, 4, '3 HQ', 'pre-orders by status', (select coalesce(string_agg(status || ' ' || n, ' · ' order by status), '')
                                   from (select status, count(*) n from public.preorders group by status) x)
  union all select 3, 5, '3 HQ', 'expenses EGP', (select coalesce(sum(amount), 0) from public.expenses where voided_at is null)::text
  union all select 3, 6, '3 HQ', 'other income EGP', (select coalesce(sum(amount), 0) from public.other_income where voided_at is null)::text
  union all select 3, 7, '3 HQ', 'restocked pieces', (select coalesce(sum(qty), 0) from public.stock_restocks where voided_at is null)::text
  union all select 3, 8, '3 HQ', 'adjusted pieces', (select coalesce(sum(qty), 0) from public.stock_adjustments where voided_at is null)::text
  union all select 3, 9, '3 HQ', 'cost of caps sold', (select coalesce(sum(m.qty * coalesce(m.cost_per_piece, 0)), 0)
                                   from public.inventory_moves m where m.kind = 'sold' and m.voided_at is null)::text
  -- 4) money HQ expects in each payment method
  union all select 4, coalesce(sort, 0) * 1000 + id, '4 money', name, public.hq_expected_balance(id)::text
  from public.payment_methods
) x
order by s, o;
