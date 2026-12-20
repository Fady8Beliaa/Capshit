-- =====================================================================
-- cap'S,hit HQ: 22 SHOP SETTINGS  (run after 21-hq-notifications.sql)
--
-- 1) hq_set_setting(key, value): lets an admin change ONLY these four
--    app_settings from HQ → Settings. Everything else in app_settings
--    (staff_pin, dashboard_key, ...) stays untouchable from the app.
--      preorders_open          'true' / 'false'
--      promo_pct               0–90   (% off a pre-order with a HIT- code)
--      xmas_drop_date          'YYYY-MM-DD' or '' (website countdown)
--      notify_big_expense_egp  0–10,000,000
-- 2) The bell: a brand-new member being switched on for the first time
--    no longer says "was re-activated" (that only fires for real
--    re-activations). Everything else in 21 stays as it is.
--
-- ADD-ONLY, safe to re-run.
-- =====================================================================

do $$ begin
  if to_regclass('public.notifications') is null then
    raise exception 'Run 21-hq-notifications.sql first. Nothing changed.';
  end if;
end $$;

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

-- the four settings, for the Settings screen (admins only)
create or replace function public.hq_shop_settings() returns json
language sql stable security definer set search_path = public as $$
  select case when not hq_is_admin() then json_build_object('status', 'forbidden') else json_build_object(
    'status', 'ok',
    'preorders_open', coalesce((select value from app_settings where key = 'preorders_open'), 'true'),
    'promo_pct', coalesce((select value from app_settings where key = 'promo_pct'), '0'),
    'xmas_drop_date', coalesce((select value from app_settings where key = 'xmas_drop_date'), ''),
    'notify_big_expense_egp', coalesce((select value from app_settings where key = 'notify_big_expense_egp'), '2000')) end;
$$;

-- bell: a new member switched on for the first time isn't a "re-activation"
create or replace function public.hq_n_profiles() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform hq_notify('member_added', 'info', 'New member: ' || new.username, 'Starts as staff.', 'members', 'admins', null);
  elsif new.role <> old.role then
    perform hq_notify('member_role', 'warning', new.display_name || ' is now ' || new.role, null, 'members', 'admins', null);
  elsif new.active <> old.active then
    if new.active and not old.active and new.must_change_password and old.created_at > now() - interval '1 day'
       and not exists (select 1 from login_attempts where username = new.username and ok) then
      return null;   -- first switch-on of a login that has never been used
    end if;
    perform hq_notify('member_active', 'warning', new.display_name || case when new.active then ' was re-activated' else ' was deactivated' end,
                      null, 'members', 'admins', null);
  end if;
  return null;
end $$;

revoke all on function public.hq_set_setting(text, text), public.hq_shop_settings(), public.hq_n_profiles() from public, anon, authenticated;
grant execute on function public.hq_set_setting(text, text) to authenticated;
grant execute on function public.hq_shop_settings()         to authenticated;

select 'shop settings installed' as status;
