-- =====================================================================
-- cap'S,hit HQ: 31 CAP COST · APPLY
--
-- Sets the cost of every current cap to 208.5 EGP and re-costs their past
-- sales, gifts and stock loss/found entries at 208.5, so "Real profit",
-- margins and stock value use the real cost. Caps marked "coming soon"
-- (e.g. the Xmas Edition) are left out: set new caps' cost in HQ → Stock.
--
-- Run 30-cap-cost-PREVIEW.sql first and check the numbers.
-- Back up first: Table Editor → Export → CSV for inventory_items,
-- inventory_moves and stock_adjustments.
--
-- NOT touched: restocks (what you actually paid each supplier, and the
-- Stock expense they created), sale prices, quantities, notes and money.
-- Safe to run twice: the second run changes nothing.
-- To use another cost, change 208.5 below (one place).
-- =====================================================================
do $$
declare
  v_cost numeric := 208.5;
  n_caps int; n_moves int; n_adj int;
begin
  update public.inventory_items set cost_per_piece = v_cost
   where shop_status is distinct from 'coming_soon' and cost_per_piece is distinct from v_cost;
  get diagnostics n_caps = row_count;
  update public.inventory_moves m set cost_per_piece = v_cost from public.inventory_items i
   where i.id = m.item_id and i.shop_status is distinct from 'coming_soon' and m.cost_per_piece is distinct from v_cost;
  get diagnostics n_moves = row_count;
  update public.stock_adjustments a set cost_per_piece = v_cost from public.inventory_items i
   where i.id = a.item_id and i.shop_status is distinct from 'coming_soon' and a.cost_per_piece is distinct from v_cost;
  get diagnostics n_adj = row_count;
  raise notice 'Cap cost set to % EGP: % caps, % sales/gifts, % stock adjustments updated.', v_cost, n_caps, n_moves, n_adj;
end $$;

-- what it looks like now
select i.name as cap, i.shop_status, round(i.cost_per_piece, 2) as cost_per_cap,
       count(m.*) filter (where m.cost_per_piece is distinct from i.cost_per_piece) as entries_with_a_different_cost
from public.inventory_items i left join public.inventory_moves m on m.item_id = i.id
group by i.id, i.name, i.cost_per_piece order by i.name;
-- every current cap: cost_per_cap 208.50, entries_with_a_different_cost 0 (coming-soon caps unchanged)
