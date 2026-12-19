-- =====================================================================
-- cap'S,hit HQ: 12 FIRST ADMINS  (run once, after 10-hq-install.sql)
--
-- STEP 1, in Supabase → Authentication → Users → Add user → Create new user,
-- create these three (tick "Auto Confirm User"; no email is ever sent):
--
--     fady@hq.capshit.local      (strong password)
--     youssef@hq.capshit.local   (strong password)
--     ibrahim@hq.capshit.local   (strong password)
--
--   The part before @ becomes the username they type in HQ.
--   If Supabase refuses the .local address, use any domain you like
--   (e.g. @capshit-hq.app) and set the same domain in HQ's settings.
--
-- STEP 2: run this file. It promotes them to admin with their titles.
-- Every new user starts as STAFF; after this, admins promote people in HQ.
-- They'll be asked to choose a new password on first sign-in.
-- =====================================================================
do $$
declare
  r record; n int;
begin
  for r in select * from (values
      ('fady',    'Fady',    array['Administrator', 'Technician'], false),
      ('youssef', 'Youssef', array['Partner'],                     true),
      ('ibrahim', 'Ibrahim', array['Partner'],                     true)
    ) v(username, display_name, titles, is_partner)
  loop
    update public.profiles
       set role = 'admin', display_name = r.display_name, titles = r.titles,
           is_partner = r.is_partner, active = true
     where username = r.username;
    get diagnostics n = row_count;
    if n = 0 then
      raise exception 'No user "%" found. Create %@hq.capshit.local in Authentication → Users first. Nothing changed.',
        r.username, r.username;
    end if;
  end loop;
end $$;

select username, display_name, role, titles, is_partner, active
from public.profiles order by role, username;
