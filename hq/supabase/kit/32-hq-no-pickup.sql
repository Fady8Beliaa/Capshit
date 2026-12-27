-- =====================================================================
-- cap'S,hit HQ: 32 NO PICKUP  (run after 24; safe any time)
--
-- Pickup isn't offered any more: every order is delivered. This script hides
-- the Pickup method in HQ (archived, so old runs keep their history).
--
-- The flat delivery fee (80 EGP) was being added to pickup runs too. On a
-- delivered pickup run that would book 80 EGP of delivery income that never
-- existed. From now on a pickup run always has fee 0.
--
-- This script also sets the fee to 0 on pickup runs that are still open
-- (not delivered yet: nothing has been booked for them).
-- It does NOT change anything already booked: the last table lists any
-- delivered pickup run that booked a fee, so you can decide what to do.
-- =====================================================================

do $$ begin
  if to_regclass('public.deliveries') is null then raise exception 'Run 24-hq-delivery.sql first. Nothing changed.'; end if;
end $$;

create or replace function public.hq_pickup_no_fee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from delivery_methods where id = new.method_id and kind = 'pickup') then
    new.fee_charged := 0;
  end if;
  return new;
end $$;
drop trigger if exists hq_pickup_no_fee on public.deliveries;
create trigger hq_pickup_no_fee before insert or update of method_id, fee_charged on public.deliveries
  for each row execute function public.hq_pickup_no_fee();
revoke all on function public.hq_pickup_no_fee() from public, anon;

-- pickup is no longer offered: hide the method (old runs keep it in their history)
update public.delivery_methods set archived_at = now() where kind = 'pickup' and archived_at is null;

-- open pickup runs: drop the fee (nothing booked yet)
update public.deliveries d set fee_charged = 0
  from public.delivery_methods m
 where m.id = d.method_id and m.kind = 'pickup' and d.fee_charged <> 0
   and d.status not in ('delivered', 'returned', 'cancelled');

-- already delivered pickup runs that booked a fee (left as they are; empty = nothing to check)
select d.ref, d.customer_name, d.fee_charged as fee_booked, d.delivered_at
  from public.deliveries d join public.delivery_methods m on m.id = d.method_id
 where m.kind = 'pickup' and d.status = 'delivered' and d.fee_charged <> 0
 order by d.delivered_at;
