-- ===== cap'S,hit — restock 15 Dec: +12 Green (new cap), +24 Grey =====
-- Safe to run twice: the second run does nothing.
do $$
declare grey_id int; n int;
begin
  if exists (select 1 from app_settings where key = 'restock_2026_12_15') then
    raise notice 'Already done, nothing changed.'; return;
  end if;

  -- +24 Grey (added to its stock, sales history untouched)
  select count(*), min(id) into n, grey_id from inventory_items where lower(trim(name)) = 'grey';
  if n <> 1 then
    raise exception 'Expected exactly one cap called "Grey", found %. Nothing changed.', n;
  end if;
  update inventory_items set start_qty = start_qty + 24 where id = grey_id;

  -- new cap: Green, 12 pieces, 400 EGP
  if exists (select 1 from inventory_items where lower(trim(name)) = 'green') then
    update inventory_items set start_qty = start_qty + 12 where lower(trim(name)) = 'green';
  else
    insert into inventory_items (name, start_qty, price, sort, color)
    values ('Green', 12, 400, (select coalesce(max(sort), 0) + 1 from inventory_items), '#2E8B57');
  end if;

  insert into app_settings (key, value) values ('restock_2026_12_15', now()::text);
end $$;

select name, start_qty as total_stock, price, color from inventory_items order by sort, id;
