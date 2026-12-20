-- =====================================================================
-- cap'S,hit: 23 NO NEW GAME CODES  (run after 22-hq-settings.sql)
--
-- Nobody can WIN a new promo code anymore. Codes people already won keep
-- working everywhere: the website cart, pre-orders, the /staff stand page,
-- the HQ Cashier and pre-order pickup. All 200 codes stay saved.
--
-- One switch, enforced in the database (so no page can get around it):
--     app_settings.new_codes_enabled = 'false'
-- To hand out codes again later: HQ → Settings → Website shop, or
--     update app_settings set value = 'true' where key = 'new_codes_enabled';
-- ADD-ONLY (one setting, one trigger, two settings functions re-created). Safe to re-run.
-- =====================================================================

do $$ begin
  if to_regprocedure('public.hq_set_setting(text,text)') is null then
    raise exception 'Run 22-hq-settings.sql first. Nothing changed.';
  end if;
end $$;

insert into public.app_settings (key, value) values ('new_codes_enabled', 'false')
on conflict (key) do update set value = 'false';

-- the guard: while new codes are off, an unclaimed code can't become claimed, whichever function tries.
-- Using (redeeming) a code that was already won is NOT affected.
create or replace function public.promo_codes_no_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.claimed_at is null and new.claimed_at is not null
     and coalesce((select value from app_settings where key = 'new_codes_enabled'), 'true') <> 'true' then
    raise exception 'no_new_codes: promo codes are not handed out anymore';
  end if;
  return new;
end $$;
drop trigger if exists promo_codes_no_new on public.promo_codes;
create trigger promo_codes_no_new before update of claimed_at on public.promo_codes
  for each row execute function public.promo_codes_no_new();

-- HQ Settings can flip the switch (admins only)
create or replace function public.hq_set_setting(p_key text, p_value text) returns json
language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  if not hq_is_admin() then return json_build_object('status', 'forbidden'); end if;
  if p_key = 'preorders_open' then
    if v not in ('true', 'false') then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'promo_pct' then
    if v !~ '^\d{1,2}$' or v::int > 90 then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'xmas_drop_date' then
    if v <> '' and (v !~ '^\d{4}-\d{2}-\d{2}$' or to_date(v, 'YYYY-MM-DD')::text <> v) then
      return json_build_object('status', 'invalid');
    end if;
  elsif p_key = 'new_codes_enabled' then
    if v not in ('true', 'false') then return json_build_object('status', 'invalid'); end if;
  elsif p_key = 'notify_big_expense_egp' then
    if v !~ '^\d{1,8}$' then return json_build_object('status', 'invalid'); end if;
  else
    return json_build_object('status', 'not_allowed');
  end if;
  insert into app_settings (key, value) values (p_key, v)
  on conflict (key) do update set value = excluded.value;
  -- app_settings has no audit trigger, so log the change here
  insert into activity_log (actor, action, table_name, row_id, after)
  values ((select id from profiles where id = auth.uid()), 'update', 'app_settings', p_key, jsonb_build_object('key', p_key, 'value', v));
  return json_build_object('status', 'ok', 'key', p_key, 'value', v);
exception when invalid_datetime_format or datetime_field_overflow then
  return json_build_object('status', 'invalid');
end $$;

create or replace function public.hq_shop_settings() returns json
language sql stable security definer set search_path = public as $$
  select case when not hq_is_admin() then json_build_object('status', 'forbidden') else json_build_object(
    'status', 'ok',
    'preorders_open', coalesce((select value from app_settings where key = 'preorders_open'), 'true'),
    'promo_pct', coalesce((select value from app_settings where key = 'promo_pct'), '0'),
    'xmas_drop_date', coalesce((select value from app_settings where key = 'xmas_drop_date'), ''),
    'new_codes_enabled', coalesce((select value from app_settings where key = 'new_codes_enabled'), 'true'),
    'notify_big_expense_egp', coalesce((select value from app_settings where key = 'notify_big_expense_egp'), '2000')) end;
$$;

revoke all on function public.promo_codes_no_new() from public, anon, authenticated;
revoke all on function public.hq_set_setting(text, text), public.hq_shop_settings() from public, anon, authenticated;
grant execute on function public.hq_set_setting(text, text), public.hq_shop_settings() to authenticated;

select 'no new codes' as status,
       (select count(*) from promo_codes) as codes_saved,
       (select count(*) from promo_codes where claimed_at is not null) as won,
       (select count(*) from promo_codes where claimed_at is not null and redeemed_at is null) as won_and_still_usable;
