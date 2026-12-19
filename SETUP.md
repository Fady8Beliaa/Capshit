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

### 6. Early wins + private dashboard (run once)
In the SQL Editor, run these two files from the `sql/` folder, each in its own new query:
1. `sql/early-win.sql`: lets players who reach the target early claim a code. **Run this before the new game goes live**, or early winners get "Something's off".
2. `sql/dashboard.sql`: creates the dashboard. The last line prints `your_dashboard_key`. Your private link is:
   `https://<site>/dashboard#<your_dashboard_key>`
   Anyone with that link can see every lead (names, phones, IG) and the unused codes, but can't change anything. Share it only with your team.

3. `sql/staff-list.sql`: lets the staff PIN open the **Who submitted** list on `/staff` (everyone who won, with filters for "not at stand yet" / "used", and tap a person to check their code).

4. `sql/inventory.sql`: creates the stand inventory (Blue Banana, Marlboro Olive, Pink Cola, Grey, Purple: 12 pieces each, 400 EGP). Open `/inventory` with the staff PIN (or tap 📦 INVENTORY on `/staff`): rename the caps with ✎ edit, then log every sale (💸 SELL: quantity, price, note) or piece you keep (🎁 KEEP). Undo fixes mistakes; ⬇ CSV downloads the sales log, ⬇ Stock CSV the stock per cap.

To change the link later (e.g. someone left the team), run:
```sql
update app_settings set value = replace(gen_random_uuid()::text, '-', '') where key = 'dashboard_key';
select value from app_settings where key = 'dashboard_key';
```

---

## Part 2: Deploy
Open this folder in Claude Code and paste the prompt from `CLAUDE_CODE_PROMPT.md`.

You get two pages:
- `https://<site>.vercel.app/`: **the game**. This is the link for the QR code.
- `https://<site>.vercel.app/staff`: **your redeem page**. Keep it private.
- `https://<site>.vercel.app/dashboard#<key>`: **the team dashboard** (who submitted, codes left, available codes). View only.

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

## Code drops (optional): only release some codes at a time

Run `sql/drop.sql` in the SQL Editor. It leaves **13** unused codes live and parks the rest in a locked reserve, so the site truthfully shows **"⚠️ Only 13 codes left"**. People who already won are not touched.

- Next drop: change `keep int := 13;` to the new number (e.g. `25`) and run it again.
- Release everything: set it to `1000` and run it.
- It checks itself: if the site's counter wouldn't show the real number, it stops and changes nothing.

The home page shows "⚠️ Only N codes left" once the real count is at or below `SHOW_LEFT_UNDER` (config.js, default 25), and "🏆 X people already won one" once `HYPE_MIN_WINNERS` (default 5) have really won. When someone wins while a visitor is on the page, a "🎉 Someone just won a code!" toast pops up.

## Restocks

- **15 Dec: +12 Green (new cap), +24 Grey.** Run `sql/restock-2026-12-15.sql` once. Running it again changes nothing.
  - **Correction:** the 12 "Green" are Marlboro Olive. Run `sql/fix-green-olive.sql` once: it removes the Green card, adds its 12 to Marlboro Olive and moves any Green sales over (notes kept).
- Small top-ups later: on `/inventory` tap **✎ edit** on the cap and raise **Starting stock** (e.g. 36 → 48). Sales history stays.

## HQ (staff app)

The new staff app lives in `hq/` and deploys as its own Vercel project. Setup steps: `hq/SETUP-HQ.md`.
