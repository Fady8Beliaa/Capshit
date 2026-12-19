-- =====================================================================
-- cap'S,hit HQ: 13 LABEL OLD SALES  (optional, run after 10-hq-install.sql)
--
-- Sales logged on the old PIN page have no source, event or payment
-- method. This fills those EMPTY labels only; quantities, prices and
-- notes are never touched, so every number stays the same.
--
--   A) Entries from 13–15 Dec 2026 (Cairo time) → source "Event",
--      event "MUST Winter Festival".
--   B) Payment method guessed from the note: "instapay", "vodafone",
--      "orange", "visa"/"card", or "cash".
--      Entries whose note says nothing stay "Not set"; fix them in HQ.
--   C) Each old sale records the cap's list price, so manual discounts
--      (e.g. sold at 350 instead of 400) show up as discounts.
--
-- Run PREVIEW first (read-only). If it looks right, run the APPLY block.
-- Safe to re-run: it only touches entries that are still unlabelled.
-- =====================================================================

-- ---------- PREVIEW (changes nothing) ----------
select m.id, (m.created_at at time zone 'Africa/Cairo') as cairo_time, i.name as cap, m.kind, m.qty, m.price, m.note,
       case when (m.created_at at time zone 'Africa/Cairo')::date between date '2026-12-13' and date '2026-12-15'
            then 'Event · MUST Winter Festival' else 'Not set' end as source_will_be,
       case when m.kind <> 'sold' then '—'
            when m.note ~* 'insta ?pay'         then 'InstaPay'
            when m.note ~* 'vodafone|voda'      then 'Vodafone Cash'
            when m.note ~* 'orange'             then 'Orange Cash'
            when m.note ~* '\m(visa|card)\M'    then 'Visa'
            when m.note ~* '\mcash\M'           then 'Cash'
            else 'Not set' end as payment_will_be
from public.inventory_moves m join public.inventory_items i on i.id = m.item_id
where m.order_id is null and m.voided_at is null
order by m.created_at;

-- ---------- APPLY ----------
do $$
declare
  v_event int  := (select id from public.events where lower(name) = 'must winter festival');
  v_src   int  := (select id from public.sources where lower(name) = 'event');
  r record; v_order bigint; v_pm int; n int := 0;
begin
  if v_event is null or v_src is null then
    raise exception 'Run 10-hq-install.sql first (event/source missing). Nothing changed.';
  end if;
  for r in select m.* from public.inventory_moves m
            where m.order_id is null and m.voided_at is null order by m.id loop
    v_pm := case when r.kind <> 'sold' then null
                 when r.note ~* 'insta ?pay'      then (select id from public.payment_methods where lower(name) = 'instapay')
                 when r.note ~* 'vodafone|voda'   then (select id from public.payment_methods where lower(name) = 'vodafone cash')
                 when r.note ~* 'orange'          then (select id from public.payment_methods where lower(name) = 'orange cash')
                 when r.note ~* '\m(visa|card)\M' then (select id from public.payment_methods where lower(name) = 'visa')
                 when r.note ~* '\mcash\M'        then (select id from public.payment_methods where lower(name) = 'cash')
            end;
    insert into public.orders (kind, created_at, staff_id, source_id, event_id, pay_method_id)
    values (r.kind, r.created_at, null,
            case when (r.created_at at time zone 'Africa/Cairo')::date between date '2026-12-13' and date '2026-12-15' then v_src end,
            case when (r.created_at at time zone 'Africa/Cairo')::date between date '2026-12-13' and date '2026-12-15' then v_event end,
            v_pm)
    returning id into v_order;
    update public.inventory_moves m
       set order_id = v_order,
           list_price = coalesce(m.list_price, (select price from public.inventory_items where id = m.item_id))
     where m.id = r.id;
    n := n + 1;
  end loop;
  raise notice 'Labelled % old entries.', n;
end $$;
