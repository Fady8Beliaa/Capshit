# cap'S,hit: Setup Guide

## Part 1: Supabase (10 min)

### 1. Create the project
1. Go to supabase.com → **New project**.
2. Name: `capshit`. Set a database password and save it somewhere. You won't need it today, but don't lose it.
3. Region: **Central EU (Frankfurt)**, the closest one to Egypt.
4. Click **Create** and wait about 2 minutes until the dashboard loads.

### 2. Run the SQL file
1. In the left sidebar, open **SQL Editor** → **New query**.
2. Open `supabase.sql`, copy **all** of it, paste it in, and click **Run**.
3. You should see **"Success. No rows returned"**. If Supabase shows a warning about "destructive operations", click confirm. That's the permissions lines; nothing gets deleted.
4. Check it worked: go to **Table Editor** → `promo_codes`. You should see **200 rows**, each with a code like `HIT-7KQ2M` and empty columns.

### 3. Set your staff PIN
Back in the SQL Editor, in a new query, run:
```sql
update app_settings set value = 'pick-something-long-1234' where key = 'staff_pin';
```
You'll type this PIN on `/staff`. Make it long, because anyone who finds the staff page can guess at it.

### 4. Copy your keys
Go to **Project Settings** (gear icon) → **API** / **API Keys**:
- **Project URL**: looks like `https://abcdxyz.supabase.co`
- **anon public** key (older projects) or **publishable** key (`sb_publishable_...`, newer projects)

These two go into `config.js`.
⚠️ **Never** use the `service_role` or `secret` key on the site. That key gets past every lock.

### 5. Quick sanity test (SQL Editor)
```sql
select codes_left();                      -- should return 200
select staff_stats('your-pin-here');      -- status ok, claimed 0
```

---

## Part 2: Deploy
Open this folder in Claude Code and paste the prompt from `CLAUDE_CODE_PROMPT.md`.

You get two pages:
- `https://<site>.vercel.app/`: **the game**. This is the link for the QR code.
- `https://<site>.vercel.app/staff`: **your redeem page**. Keep it private.

---

## Part 3: Before opening the stand
1. On your phone, play a full round, win, and claim a code.
2. Open `/staff`, enter the PIN, then check and redeem that code. You should see ✅ and then 🎉.
3. Wipe the test data (SQL Editor):
```sql
update promo_codes set claimed_at=null, name=null, phone=null, instagram=null,
  score=null, play_ms=null, redeemed_at=null;
```
4. On your phone, clear the site data (or use a private tab), because your test code is saved on the device.
5. Make the QR code for the production URL and print it big.

---

## Part 4: During the festival (cheat sheet)

**See your leads:** Table Editor → `promo_codes`, then sort by `claimed_at`.

**Export to Excel:** Table Editor → `promo_codes` → **Export → CSV**.

**Useful queries:**
```sql
-- all leads, newest first
select code, name, phone, instagram, score, claimed_at, redeemed_at
from promo_codes where claimed_at is not null order by claimed_at desc;

-- claimed but NOT redeemed (follow up on WhatsApp)
select name, phone, instagram, code from promo_codes
where claimed_at is not null and redeemed_at is null;

-- make the game easier/harder (also change TARGET in config.js to match!)
update app_settings set value = '30' where key = 'min_score';

-- undo a redemption you tapped by mistake
update promo_codes set redeemed_at = null where code = 'HIT-XXXXX';
```

**Need more than 200 codes?** Run this with the new total, then set `TOTAL_CODES` in `config.js` to match:
```sql
do $$ begin
  while (select count(*) from promo_codes) < 300 loop
    insert into promo_codes (code) values (gen_code()) on conflict (code) do nothing;
  end loop;
end $$;
```

**If you see "Network's being shit" on the site:** first check that the URL and key in `config.js` are right. In Supabase, also check that the project isn't paused (free projects pause after a week of no use).
