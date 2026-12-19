-- =====================================================================
-- cap'S,hit: 01 PRE-CHECK  (read-only, changes nothing) — run on LIVE first
--
-- HQ's install upgrades the 4 functions behind the old /inventory page.
-- This checks that live still has exactly the versions from your SQL files
-- (04-inventory.sql), ignoring comments and spacing. Every row should say OK.
--
-- If any row says CHANGED: don't install yet. Run this and send Claude the result:
--   select pg_get_functiondef('<name>'::regproc);
-- =====================================================================
with expected(name, hash) as (values
  ('inv_add',         '5900feb606980a32deecda659569e29f'),
  ('inv_delete',      'f31e4463e9b4502f06376f4222c4a1d8'),
  ('inv_pin_ok',      'ade63d4f241d393f3bc3c195d4cd3e98'),
  ('inv_state',       '3e5ca4da5562c8b0b696c86c4d7b70b9'),
  ('inv_update_item', 'caabb83e94da8009afed0265deca2034')),
live as (
  select p.proname as name,
         md5(regexp_replace(regexp_replace(regexp_replace(regexp_replace(lower(pg_get_functiondef(p.oid)),
             '--[^\n]*', '', 'g'), '\s+', '', 'g'), 'public\.', '', 'g'), ';', '', 'g')) as hash,
         pg_get_functiondef(p.oid) like '%hq_stock%' or pg_get_functiondef(p.oid) like '%voided_at%' as is_hq
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public')
select e.name,
       case when l.hash is null then 'MISSING'
            when l.hash = e.hash then 'OK'
            when l.is_hq then 'OK (already the HQ version)'
            else 'CHANGED (send to Claude)' end as status
from expected e left join live l on l.name = e.name
union all
select 'HQ already installed?', case when to_regclass('public.orders') is null then 'no (good, first install)'
                                     else 'yes (re-running is safe)' end
union all
select 'tables', case when to_regclass('public.inventory_items') is not null and to_regclass('public.inventory_moves') is not null
                        and to_regclass('public.promo_codes') is not null and to_regclass('public.app_settings') is not null
                      then 'OK' else 'MISSING' end;
