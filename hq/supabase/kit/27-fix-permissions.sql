-- =====================================================================
-- cap'S,hit HQ: 27 FIX PERMISSIONS  (run after 24; safe any time)
--
-- Gives the website and HQ back their access to the delivery, returns
-- and profile functions. On live the website lost access to the new
-- checkout, delivery options and tracking (it fell back to the old ones).
--
-- Only GRANTs: changes no data, no numbers, no function. Safe to re-run.
-- Functions that don't exist yet (e.g. profiles before 26) are skipped.
-- =====================================================================

do $$
declare g record;
begin
  for g in select * from (values
    -- website (public key) + HQ
    ('public.shop_delivery_options()', 'anon, authenticated'),
    ('public.preorder_submit_v2(text, text, text, jsonb, text, text, text, text, int, text, text, text, text, text)', 'anon, authenticated'),
    ('public.preorder_track_v2(text, text)', 'anon, authenticated'),
    ('public.return_request_submit(text, text, text, text, int, int, text)', 'anon, authenticated'),
    ('public.preorder_submit(text, text, text, jsonb, text, text, text)', 'anon, authenticated'),
    ('public.preorder_track(text, text)', 'anon, authenticated'),
    -- HQ only (each function checks admin / courier itself)
    ('public.hq_stock_available(int)', 'authenticated'),
    ('public.hq_delivery_from_preorder(bigint, int, int, date, int, text, int, jsonb, text, int, text)', 'authenticated'),
    ('public.hq_delivery_create(text, text, int, text, jsonb, int, int, text, text, text, int, date, int, text, int, text)', 'authenticated'),
    ('public.hq_delivery_assign(bigint, int, int, date, int, int, text)', 'authenticated'),
    ('public.hq_delivery_set_status(bigint, text, text, text, numeric, int)', 'authenticated'),
    ('public.hq_delivery_set_status(bigint, text, text, text, numeric, int, boolean)', 'authenticated'),
    ('public.hq_courier_settle(int, numeric, int, numeric, text)', 'authenticated'),
    ('public.hq_deliveries(text, date, date, int)', 'authenticated'),
    ('public.hq_delivery_dashboard(date, date)', 'authenticated'),
    ('public.hq_returns(text)', 'authenticated'),
    ('public.hq_return_update(bigint, text, text, text, numeric, int, boolean)', 'authenticated'),
    ('public.hq_return_add_photo(bigint, text)', 'authenticated'),
    ('public.hq_reserved_caps()', 'authenticated'),
    ('public.hq_delivery_refs()', 'authenticated'),
    ('public.hq_delivery_save(text, int, jsonb)', 'authenticated'),
    ('public.hq_can_delivery_path(text)', 'authenticated'),
    ('public.hq_preorders(text, int)', 'authenticated'),
    ('public.hq_set_setting(text, text)', 'authenticated'),
    ('public.hq_preorder_set_status(bigint, text, text)', 'authenticated'),
    ('public.hq_fulfill_preorder(bigint, jsonb, int, int, int, text)', 'authenticated'),
    ('public.hq_my_profile()', 'authenticated'),
    ('public.hq_update_my_profile(text, text, text, text)', 'authenticated')
  ) as t(fn, who) loop
    if to_regprocedure(g.fn) is not null then
      execute format('grant execute on function %s to %s', g.fn, g.who);
    end if;
  end loop;
end $$;

-- tell the API to pick up the change right away
notify pgrst, 'reload schema';

-- check: every row should say true
select fn as website_function, has_function_privilege('anon', fn, 'execute') as website_can_use
from (values ('public.shop_delivery_options()'),
             ('public.preorder_submit_v2(text, text, text, jsonb, text, text, text, text, int, text, text, text, text, text)'),
             ('public.preorder_track_v2(text, text)'),
             ('public.return_request_submit(text, text, text, text, int, int, text)')) as t(fn);
