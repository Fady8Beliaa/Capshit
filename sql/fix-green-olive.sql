-- ===== cap'S,hit — fix 15 Dec restock: the 12 "Green" pieces are Marlboro Olive =====
-- Removes the separate "Green" cap, adds its pieces to Marlboro Olive, and moves any
-- sales/keeps logged under Green over to Marlboro Olive (notes kept). Grey is not touched.
-- Safe to run twice: the second run does nothing.
do $$
declare olive_id int; green_id int; green_qty int; n int; moved int;
begin
  if exists (select 1 from app_settings where key = 'fix_green_olive_2026_12_15') then
    raise notice 'Already done, nothing changed.'; return;
  end if;

  select count(*), min(id) into n, olive_id from inventory_items where lower(name) like '%olive%';
  if n <> 1 then raise exception 'Expected exactly one Olive cap, found %. Nothing changed.', n; end if;

  select count(*), min(id) into n, green_id from inventory_items where lower(trim(name)) = 'green';
  if n <> 1 then raise exception 'Expected exactly one cap called "Green", found %. Nothing changed.', n; end if;
  select start_qty into green_qty from inventory_items where id = green_id;

  update inventory_moves set item_id = olive_id where item_id = green_id;
  get diagnostics moved = row_count;
  update inventory_items set start_qty = start_qty + green_qty where id = olive_id;
  delete from inventory_items where id = green_id;

  insert into app_settings (key, value) values ('fix_green_olive_2026_12_15', now()::text);
  raise notice 'Added % pieces to Marlboro Olive, moved % logged entries from Green.', green_qty, moved;
end $$;

select name, start_qty as total_stock, price, color from inventory_items order by sort, id;
