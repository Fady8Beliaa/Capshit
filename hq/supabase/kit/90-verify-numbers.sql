-- =====================================================================
-- cap'S,hit: 90 VERIFY NUMBERS  (read-only, changes nothing)
--
-- Run BEFORE any migration and save the result (screenshot or copy).
-- Run AFTER: every number and the fingerprint must be identical.
-- (Once you start voiding or restocking in HQ the numbers will move,
--  as they should. Compare right after a migration.)
-- =====================================================================

-- 1) One line to compare: if this matches, nothing in your sales, caps
--    or promo codes changed.
select
  (select count(*) from public.inventory_items)                                   as caps,
  (select count(*) from public.inventory_moves)                                   as entries,
  (select coalesce(sum(qty), 0) from public.inventory_moves where kind = 'sold')  as pieces_sold,
  (select coalesce(sum(qty), 0) from public.inventory_moves where kind = 'kept')  as pieces_kept,
  (select coalesce(sum(qty * price), 0) from public.inventory_moves where kind = 'sold') as egp_in,
  (select coalesce(sum(start_qty), 0) from public.inventory_items)                as total_stock,
  (select count(*) from public.promo_codes where claimed_at is not null)          as codes_won,
  (select count(*) from public.promo_codes where redeemed_at is not null)         as codes_used,
  md5(
    coalesce((select string_agg(concat_ws('|', id, name, start_qty, price, color), ',' order by id)
              from public.inventory_items), '') || '#' ||
    coalesce((select string_agg(concat_ws('|', id, item_id, kind, qty, price, note, created_at), ',' order by id)
              from public.inventory_moves), '') || '#' ||
    coalesce((select string_agg(concat_ws('|', code, claimed_at, phone, redeemed_at), ',' order by code)
              from public.promo_codes), '')
  ) as fingerprint;

-- 2) Per cap: what the stand page shows
select i.name as cap,
       i.start_qty as total_stock,
       coalesce(sum(m.qty) filter (where m.kind = 'sold'), 0) as sold,
       coalesce(sum(m.qty) filter (where m.kind = 'kept'), 0) as kept,
       i.start_qty - coalesce(sum(m.qty), 0)                  as left_,
       coalesce(sum(m.qty * m.price) filter (where m.kind = 'sold'), 0) as egp_in
from public.inventory_items i
left join public.inventory_moves m on m.item_id = i.id
group by i.id order by i.sort, i.id;
