-- =====================================================================
-- cap'S,hit HQ: 26 MY PROFILE  (run after 10; any time)
--
-- Everyone in HQ gets a profile page: name, a short bio, a phone /
-- WhatsApp number and an avatar colour, plus their own sales stats.
-- Each member can only read and change their OWN profile here; role,
-- titles, username and active stay with admins (Members page).
--
-- ADD-ONLY: three new optional columns on profiles and two functions.
-- Changes no numbers. Safe to re-run.
-- =====================================================================

alter table public.profiles add column if not exists bio          text check (char_length(bio) <= 280);
alter table public.profiles add column if not exists phone        text check (char_length(phone) <= 20);
alter table public.profiles add column if not exists avatar_color text check (avatar_color ~ '^#[0-9A-Fa-f]{6}$');

-- My profile + my numbers (sales I rang up in the cashier, not voided)
create or replace function public.hq_my_profile() returns json
language sql stable security definer set search_path = public as $$
  select case when p.id is null then json_build_object('status', 'not_signed_in') else json_build_object(
    'status', 'ok', 'id', p.id, 'username', p.username, 'display_name', p.display_name, 'role', p.role, 'titles', p.titles,
    'bio', p.bio, 'phone', p.phone, 'avatar_color', p.avatar_color, 'member_since', p.created_at,
    'stats', (select json_build_object(
        'caps_today',  coalesce(sum(m.qty) filter (where m.kind = 'sold' and (m.created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date), 0),
        'caps_month',  coalesce(sum(m.qty) filter (where m.kind = 'sold' and date_trunc('month', m.created_at at time zone 'Africa/Cairo') = date_trunc('month', now() at time zone 'Africa/Cairo')), 0),
        'egp_month',   coalesce(sum(m.qty * m.price) filter (where m.kind = 'sold' and date_trunc('month', m.created_at at time zone 'Africa/Cairo') = date_trunc('month', now() at time zone 'Africa/Cairo')), 0),
        'caps_all',    coalesce(sum(m.qty) filter (where m.kind = 'sold'), 0),
        'kept_all',    coalesce(sum(m.qty) filter (where m.kind = 'kept'), 0),
        'orders_all',  count(distinct m.order_id) filter (where m.kind = 'sold'))
      from inventory_moves m where m.staff_id = p.id and m.voided_at is null)) end
  from (select 1) one left join profiles p on p.id = auth.uid() and p.active;
$$;

-- Save my profile. Empty bio / phone = remove it.
create or replace function public.hq_update_my_profile(
  p_display_name text, p_bio text default null, p_phone text default null, p_avatar_color text default null
) returns json
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_display_name, '')); v_phone text := btrim(coalesce(p_phone, ''));
        v_color text := nullif(btrim(coalesce(p_avatar_color, '')), '');
begin
  if not exists (select 1 from profiles where id = auth.uid() and active) then return json_build_object('status', 'not_signed_in'); end if;
  if char_length(v_name) not between 1 and 60 then return json_build_object('status', 'invalid', 'field', 'display_name'); end if;
  if char_length(btrim(coalesce(p_bio, ''))) > 280 then return json_build_object('status', 'invalid', 'field', 'bio'); end if;
  if v_phone <> '' and v_phone !~ '^\+?[0-9 ]{8,18}$' then return json_build_object('status', 'invalid', 'field', 'phone'); end if;
  if v_color is not null and v_color !~ '^#[0-9A-Fa-f]{6}$' then return json_build_object('status', 'invalid', 'field', 'avatar_color'); end if;
  update profiles set display_name = v_name, bio = nullif(btrim(coalesce(p_bio, '')), ''),
         phone = nullif(regexp_replace(v_phone, '\s+', ' ', 'g'), ''), avatar_color = upper(v_color)
   where id = auth.uid();
  return json_build_object('status', 'ok');
end $$;

revoke all on function public.hq_my_profile(), public.hq_update_my_profile(text, text, text, text) from public, anon;
grant execute on function public.hq_my_profile(), public.hq_update_my_profile(text, text, text, text) to authenticated;

select 'profile ready' as status,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'profiles'
         and column_name in ('bio', 'phone', 'avatar_color')) as new_columns_should_be_3;
