-- ===== cap'S,hit — release codes in drops =====
-- Only KEEP unused codes can be won right now; the rest wait in a locked reserve.
-- The site then truthfully shows "⚠️ Only 13 codes left". Nothing about people
-- who already won changes. Run again any time with a new number:
--   next drop       → set keep to e.g. 25
--   release them all → set keep to 1000
create table if not exists promo_codes_reserve (like promo_codes including defaults);
alter table promo_codes_reserve enable row level security;
revoke all on promo_codes_reserve from anon, authenticated;

do $$
declare
  keep int := 13;   -- ← how many unused codes are live right now
  live int; got int;
begin
  -- put every reserved code back, then set aside all but `keep` unused ones (random pick)
  insert into promo_codes overriding system value select * from promo_codes_reserve on conflict do nothing;
  delete from promo_codes_reserve;
  select count(*) into live from promo_codes where claimed_at is null;
  if live > keep then
    with moved as (
      delete from promo_codes where code in (
        select code from promo_codes where claimed_at is null order by random() limit live - keep)
      returning *)
    insert into promo_codes_reserve select * from moved;
  end if;
  -- safety: the site's counter must now show the real live number, otherwise undo everything
  got := codes_left();
  if got <> least(live, keep) then
    raise exception 'codes_left() says %, expected %. Nothing changed. Send Claude: select pg_get_functiondef(''codes_left''::regproc);', got, least(live, keep);
  end if;
  raise notice 'live codes: %, in reserve: %', got, (select count(*) from promo_codes_reserve);
end $$;

-- real number of winners, for "🏆 X people already won one" on the site
create or replace function codes_won() returns int
language sql stable security definer set search_path = public as
$$ select count(*)::int from promo_codes where claimed_at is not null $$;
grant execute on function codes_won() to anon, authenticated;

select codes_left() as live_now, codes_won() as won_so_far,
       (select count(*) from promo_codes_reserve) as in_reserve;
