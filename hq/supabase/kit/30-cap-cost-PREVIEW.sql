-- =====================================================================
-- cap'S,hit HQ: 30 CAP COST · PREVIEW  (read-only, changes nothing)
--
-- Shows what 31-cap-cost-APPLY.sql would change when the cost of every
-- current cap is set to 208.5 EGP and their past sales, gifts and stock
-- losses are re-costed at 208.5. Caps marked "coming soon" (e.g. the Xmas
-- Edition) are left out: new caps get their own cost when they're added.
--
-- Why: when a cap is sold, HQ stamps the cap's cost on that sale. If the
-- cost was wrong at the time (0, or an old number), those past sales keep
-- the wrong cost, and "Real profit" is off. Changing the cost in HQ's
-- Stock page only fixes FUTURE sales (and old ones stamped at 0).
--
-- To use another cost, change 208.5 below (one place).
-- =====================================================================
with params as (select 208.5::numeric as new_cost),
per_cap as (
  select i.id, i.name, round(i.cost_per_piece, 2) as cost_now,
         coalesce(sum(m.qty) filter (where m.kind = 'sold'), 0) as caps_sold,
         coalesce(sum(m.qty) filter (where m.kind = 'kept'), 0) as caps_gifted,
         string_agg(distinct round(coalesce(m.cost_per_piece, i.cost_per_piece), 2)::text, ' / ') filter (where m.id is not null) as costs_on_past_entries,
         coalesce(sum(round(m.qty * coalesce(m.cost_per_piece, i.cost_per_piece), 2)), 0) as cost_booked_now
  from public.inventory_items i
  left join public.inventory_moves m on m.item_id = i.id and m.voided_at is null
  where i.shop_status is distinct from 'coming_soon'
  group by i.id, i.name, i.cost_per_piece
),
adj as (
  select a.item_id, coalesce(sum(round(-a.qty * a.cost_per_piece, 2)), 0) as adj_cost_now, coalesce(sum(-a.qty), 0) as net_lost
  from public.stock_adjustments a where a.voided_at is null group by a.item_id
)
select c.name as cap,
       c.cost_now                                   as cost_per_cap_now,
       p.new_cost                                   as cost_per_cap_after,
       c.caps_sold, c.caps_gifted,
       coalesce(c.costs_on_past_entries, '—')       as costs_on_past_sales_and_gifts,
       c.cost_booked_now + coalesce(a.adj_cost_now, 0)                                    as cost_booked_now_egp,
       (c.caps_sold + c.caps_gifted + coalesce(a.net_lost, 0)) * p.new_cost               as cost_booked_after_egp,
       c.cost_booked_now + coalesce(a.adj_cost_now, 0)
         - (c.caps_sold + c.caps_gifted + coalesce(a.net_lost, 0)) * p.new_cost           as real_profit_change_egp
from per_cap c cross join params p left join adj a on a.item_id = c.id
union all
select '— ALL CAPS —', null, null, sum(c.caps_sold), sum(c.caps_gifted), null,
       sum(c.cost_booked_now + coalesce(a.adj_cost_now, 0)),
       sum((c.caps_sold + c.caps_gifted + coalesce(a.net_lost, 0)) * p.new_cost),
       sum(c.cost_booked_now + coalesce(a.adj_cost_now, 0) - (c.caps_sold + c.caps_gifted + coalesce(a.net_lost, 0)) * p.new_cost)
from per_cap c cross join params p left join adj a on a.item_id = c.id
order by 1;
-- real_profit_change_egp: negative = Real profit goes DOWN by that much (costs were too low before).
