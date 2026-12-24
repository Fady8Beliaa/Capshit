-- =====================================================================
-- cap'S,hit: 91 CASH CHECK  (read-only, changes nothing)
--
-- Why does HQ expect this much (or less than 0) in Cash?
-- Lists every entry that HQ counts for the "Cash" payment method,
-- biggest first, with a running total. Compare it with what's really in
-- the cash box. Usual fixes (in HQ, not here):
--   · an expense a partner paid personally → set "paid by" to that partner
--   · paid by InstaPay / Visa, not cash    → change its payment method
--   · cash you had before HQ               → Settings → payment methods → opening balance
-- =====================================================================
with cash as (select id from public.payment_methods where lower(name) = 'cash'),
rows_ as (
  select 'opening balance' as what, null::text as detail, opening_balance as egp, null::timestamptz as at
    from public.payment_methods where id = (select id from cash)
  union all
  select 'sales', count(*) || ' sales', sum(m.qty * m.price), max(o.created_at)
    from public.inventory_moves m join public.orders o on o.id = m.order_id
   where o.pay_method_id = (select id from cash) and m.kind = 'sold' and m.voided_at is null and o.voided_at is null
  union all
  select 'income', coalesce(c.name, '') || coalesce(' · ' || i.note, ''), i.amount, i.created_at
    from public.other_income i left join public.money_categories c on c.id = i.category_id
   where i.pay_method_id = (select id from cash) and i.voided_at is null
  union all
  select 'partner ' || replace(p.kind, '_', ' '), p.note, case when p.kind = 'money_in' then p.amount else -p.amount end, p.created_at
    from public.partner_moves p
   where p.pay_method_id = (select id from cash) and p.voided_at is null
  union all
  select 'expense', coalesce(c.name, '') || coalesce(' · ' || e.note, ''), -e.amount, e.created_at
    from public.expenses e left join public.money_categories c on c.id = e.category_id
   where e.pay_method_id = (select id from cash) and e.voided_at is null and e.paid_by is null
)
select what, detail, egp, at,
       sum(egp) over () as hq_expects_in_cash
from rows_ where egp is not null
order by abs(egp) desc;
