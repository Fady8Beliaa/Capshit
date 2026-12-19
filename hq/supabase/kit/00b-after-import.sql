-- =====================================================================
-- cap'S,hit: 00b AFTER CSV IMPORT (staging / fresh project only)
-- Run once after importing promo_codes, promo_codes_reserve, app_settings,
-- inventory_items and inventory_moves from your live CSV exports.
-- It moves the id counters past the imported rows, so new rows don't
-- collide with old ids. Changes no data.
-- =====================================================================
select setval(pg_get_serial_sequence('public.promo_codes', 'id'),
              greatest(coalesce((select max(id) from public.promo_codes), 0), 1));
select setval(pg_get_serial_sequence('public.inventory_items', 'id'),
              greatest(coalesce((select max(id) from public.inventory_items), 0), 1));
select setval(pg_get_serial_sequence('public.inventory_moves', 'id'),
              greatest(coalesce((select max(id) from public.inventory_moves), 0), 1));

-- Check: should match live
select (select count(*) from public.promo_codes)     as promo_codes,
       (select count(*) from public.inventory_items) as caps,
       (select count(*) from public.inventory_moves) as entries;
