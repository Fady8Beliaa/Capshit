-- =====================================================================
-- cap'S,hit HQ: 31 DELIVERY NUMBERS  (run after 24; safe any time)
--
-- From the numbers audit of the whole delivery chain:
-- 1) A sale that came from a delivered run can't be voided in the Cashier any
--    more. Voiding it there removed the sale but left the delivery fee as
--    income, the cash count off, the delivery "delivered" and the online order
--    "fulfilled". To undo a delivered order, use Returns (refund, replacement,
--    repair): every number stays right.
-- 2) "Money handed over": when an admin marks a run delivered and the cash is
--    already in hand, it goes straight to Cash instead of "with couriers".
--    A courier marking it delivered from his phone still leaves the cash with
--    him until it's settled in Delivery → Cash.
-- Changes no data and no numbers. Safe to re-run.
-- =====================================================================

do $$ begin
  if to_regclass('public.deliveries') is null then raise exception 'Run 24-hq-delivery.sql first. Nothing changed.'; end if;
end $$;

-- 1) a delivered run's sale is undone through Returns, not by voiding it
create or replace function public.hq_guard_delivery_sale() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.voided_at is not null and old.voided_at is null
     and exists (select 1 from deliveries where order_id = new.id and status = 'delivered') then
    raise exception 'delivery_sale: this sale came from a delivered order. Use Returns (refund, replacement or repair) instead of voiding it.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists hq_guard_delivery_sale on public.orders;
create trigger hq_guard_delivery_sale before update of voided_at on public.orders for each row execute function public.hq_guard_delivery_sale();

-- 2) the delivered step can say the courier already handed the cash over (admins)
drop function if exists public.hq_delivery_set_status(bigint, text, text, text, numeric, int);
create or replace function public.hq_delivery_set_status(
  p_id bigint, p_status text, p_note text default null, p_proof_path text default null,
  p_collected numeric default null, p_collected_method int default null, p_handed boolean default false
) returns json
language plpgsql security definer set search_path = public as $$
declare v deliveries%rowtype; v_admin boolean := hq_is_admin(); v_ok boolean; r json; v_lines jsonb;
        v_due numeric; v_method int; v_inc bigint; v_exp bigint; v_code text;
begin
  if not hq_is_member() then return json_build_object('status', 'not_signed_in'); end if;
  select * into v from deliveries where id = p_id for update;
  if not found then return json_build_object('status', 'not_found'); end if;
  if not hq_can_delivery(p_id) then return json_build_object('status', 'forbidden'); end if;
  if not v_admin and p_status not in ('out_for_delivery', 'delivered', 'failed') then
    return json_build_object('status', 'forbidden');
  end if;

  v_ok := case v.status
    when 'confirmed'        then p_status in ('processing', 'cancelled')
    when 'processing'       then p_status in ('out_for_delivery', 'confirmed', 'cancelled')
    when 'out_for_delivery' then p_status in ('delivered', 'failed')
    when 'failed'           then p_status in ('out_for_delivery', 'returned')
    else false end;
  if not coalesce(v_ok, false) then
    return json_build_object('status', 'bad_move', 'from', v.status, 'to', p_status);
  end if;
  if p_status in ('failed', 'cancelled', 'returned') and char_length(btrim(coalesce(p_note, ''))) < 2 then
    return json_build_object('status', 'invalid', 'field', 'reason');
  end if;

  if p_status = 'delivered' then
    select coalesce(sum(qty * unit_price), 0) into v_due from delivery_lines where delivery_id = p_id;
    v_due := v_due + v.fee_charged;
    -- where the money sits: prepaid → the method they paid with; COD cash → courier holds it; COD InstaPay/wallet → that method
    -- where the money sits: prepaid → the method they paid with; InstaPay / wallet → that method;
    -- cash → "with couriers" until it's settled, unless an admin says the courier already handed it over
    v_method := case when v.payment_timing = 'prepaid' then v.pay_method_id
                     when p_collected_method is null or p_collected_method = (select id from payment_methods where lower(name) = 'cash')
                          then case when coalesce(p_handed, false) and v_admin
                                    then (select id from payment_methods where lower(name) = 'cash') else hq_cod_method() end
                     else p_collected_method end;
    if v_method is null or not exists (select 1 from payment_methods where id = v_method) then
      return json_build_object('status', 'invalid', 'field', 'collected_method');
    end if;
    select jsonb_agg(jsonb_build_object('item_id', item_id, 'qty', qty, 'price', unit_price)) into v_lines
      from delivery_lines where delivery_id = p_id;
    select code into v_code from promo_codes where code = v.promo_code and claimed_at is not null and redeemed_at is null;
    perform set_config('hq.delivery_sell', p_id::text, true);
    r := hq_sell('sold', v_lines, v.source_id, null, v_method, v_code, '{}', 'Delivery ' || v.ref, v.customer_name, v.phone, null);
    perform set_config('hq.delivery_sell', '', true);
    if r->>'status' <> 'ok' then return r; end if;
    if v.fee_charged > 0 then
      insert into other_income (amount, category_id, pay_method_id, note)
      values (v.fee_charged, hq_category('income', 'Delivery fees'), v_method, 'Delivery fee ' || v.ref) returning id into v_inc;
    end if;
    -- courier pay: paid now only for non-in-house methods (in-house couriers are paid at settlement)
    if v.courier_cost > 0 and (select kind from delivery_methods where id = v.method_id) <> 'in_house' then
      insert into expenses (amount, category_id, pay_method_id, note)
      values (v.courier_cost, hq_category('expense', 'Delivery'),
              coalesce((select id from payment_methods where lower(name) = 'cash'), v_method), 'Delivery cost ' || v.ref)
      returning id into v_exp;
    end if;
    update deliveries set status = 'delivered', order_id = (r->>'order_id')::bigint, delivered_at = now(), closed_at = now(),
           collected = coalesce(p_collected, case when v.payment_timing = 'cod' then v_due else 0 end),
           collected_method_id = v_method, fee_income_id = v_inc, cost_expense_id = v_exp
     where id = p_id;
    if v.preorder_id is not null then
      update preorders set status = 'fulfilled', order_id = (r->>'order_id')::bigint, handled_by = auth.uid() where id = v.preorder_id;
    end if;
  else
    update deliveries set status = p_status,
           attempts = attempts + case when p_status = 'out_for_delivery' then 1 else 0 end,
           last_fail_reason = case when p_status = 'failed' then left(btrim(p_note), 200) else last_fail_reason end,
           closed_at = case when p_status in ('returned', 'cancelled') then now() end
     where id = p_id;
    if p_status in ('returned', 'cancelled') and v.preorder_id is not null then
      update preorders set status = 'cancelled', cancel_reason = left('Delivery ' || p_status || ': ' || btrim(p_note), 200)
       where id = v.preorder_id and status <> 'fulfilled';
    end if;
  end if;
  perform hq_delivery_log(p_id, p_status, p_note, p_proof_path);
  return json_build_object('status', 'ok', 'state', p_status, 'order_id', r->>'order_id');
end $$;

revoke all on function public.hq_delivery_set_status(bigint, text, text, text, numeric, int, boolean), public.hq_guard_delivery_sale() from public, anon;
grant execute on function public.hq_delivery_set_status(bigint, text, text, text, numeric, int, boolean) to authenticated;
notify pgrst, 'reload schema';

select 'delivery numbers locked' as status;
