-- ===== cap'S,hit — let the staff PIN open the "Who submitted" list =====
-- Run once in Supabase → SQL Editor → New query → Run (after dashboard.sql).
-- Same view-only data as the dashboard; it now also accepts the staff PIN.
-- Changes no data.

create or replace function staff_dashboard(p_key text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  k   text;
  pin text;
begin
  select value into k   from app_settings where key = 'dashboard_key';
  select value into pin from app_settings where key = 'staff_pin';
  -- opens with the dashboard link key OR the staff PIN (used by the /staff list)
  if coalesce(p_key, '') = '' or not (coalesce(p_key = k, false) or coalesce(p_key = pin, false)) then
    return json_build_object('status', 'bad_key');
  end if;

  return json_build_object(
    'status',   'ok',
    'total',    (select count(*) from promo_codes),
    'claimed',  (select count(*) from promo_codes where claimed_at is not null),
    'redeemed', (select count(*) from promo_codes where redeemed_at is not null),
    'left',     (select count(*) from promo_codes where claimed_at is null),
    'leads', coalesce((
      select json_agg(json_build_object(
               'code', code, 'name', name, 'phone', phone, 'instagram', instagram,
               'score', score, 'play_ms', play_ms,
               'claimed_at', claimed_at, 'redeemed_at', redeemed_at)
             order by claimed_at desc)
      from promo_codes where claimed_at is not null), '[]'::json),
    'available', coalesce((
      select json_agg(code order by code)
      from promo_codes where claimed_at is null), '[]'::json)
  );
end;
$$;

revoke all on function staff_dashboard(text) from public;
grant execute on function staff_dashboard(text) to anon, authenticated;

-- Check: should say bad_key
select staff_dashboard('definitely-wrong') ->> 'status' as check_result;
