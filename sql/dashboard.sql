-- ===== cap'S,hit — private dashboard =====
-- Run this ONCE in Supabase → SQL Editor → New query → Run.
-- It adds a secret dashboard key and one read-only function. It changes no existing data.

-- 1) A long random secret for the dashboard link (only created if it doesn't exist yet).
insert into app_settings (key, value)
select 'dashboard_key', replace(gen_random_uuid()::text, '-', '')
where not exists (select 1 from app_settings where key = 'dashboard_key');

-- 2) Read-only dashboard data. Only answers when the secret key matches.
create or replace function staff_dashboard(p_key text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  k text;
begin
  select value into k from app_settings where key = 'dashboard_key';
  if k is null or p_key is null or p_key <> k then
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

-- 3) Your secret key. Copy the value shown below.
--    Your private link is:  https://<your-site>/dashboard#<that value>
select value as your_dashboard_key from app_settings where key = 'dashboard_key';
