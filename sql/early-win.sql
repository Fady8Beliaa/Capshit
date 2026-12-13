-- ===== cap'S,hit — allow early wins =====
-- The game now ends the moment a player reaches the target score, so a winning
-- round can be ~30-60 s instead of the full 90 s. claim_code() used to reject any
-- round shorter than 85 s. This lowers that minimum to 20 s.
--
-- Run in Supabase → SQL Editor → New query → Run.
-- Safe: it only changes the number if it finds exactly one "85000" in claim_code.
-- Otherwise it stops with an error and changes nothing. If that happens,
-- run:  select pg_get_functiondef('claim_code'::regproc);
-- and send the result to Claude.

do $$
declare
  src   text := pg_get_functiondef('claim_code'::regproc);
  found int  := (length(src) - length(replace(src, '85000', ''))) / length('85000');
begin
  if found <> 1 then
    raise exception 'Expected exactly one "85000" in claim_code, found %. Nothing changed.', found;
  end if;
  execute replace(src, '85000', '20000');
end $$;

-- Check: should print 1
select (pg_get_functiondef('claim_code'::regproc) like '%20000%')::int as updated;
