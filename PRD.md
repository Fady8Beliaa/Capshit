# PRD: cap'S,hit Beta Site ("Hit or Shit Catcher")

**Owner:** Fady · **Status:** Built and tested, ready to deploy · **Ship date:** 13 Dec 2026 (festival Day 1)
**Event:** Winter festival stand, 13–15 Dec 2026 · **Instagram:** @cap.s.hit

---

## 1. Why this exists
cap'S,hit is a Gen Z cap brand (Rebel x Jester). At the festival stand we want to:
1. **Collect pre-order leads** for the next wave (name, phone/WhatsApp, IG).
2. **Make the stand memorable**: a 90-second game people play on their own phone after scanning a QR code.
3. **Create urgency**: only **200** winners get a unique pre-order discount code, redeemed **in person at the stand**.

The discount is the bait. The lead list is the asset.

## 2. Success metrics (festival weekend)
| Metric | Target |
|---|---|
| Codes claimed (leads) | 100+ of 200 |
| Claimed → redeemed at stand | 40%+ |
| Players who win (tune with `TARGET`) | ~30–50% |
| Site errors / double-issued codes | 0 |

## 3. Users and flows
**Player (on their phone, from the booth QR):**
Landing → PLAY → 3-2-1 countdown → 90 sec game →
- **Win** (score hits 35, the game ends instantly) → form (name, phone, IG optional) → unique code `HIT-XXXXX` → screenshot it → show it at the stand.
- **Lose** (3 junk hits, or under 35 when time runs out) → "THAT'S SHIT." → Again / Dare a friend (share).
- **Codes gone** → "ALL CODES SNATCHED." → play for fun.
- A device that already has a code sees it again ("Still yours") instead of a new form.

**Inventory (staff PIN):** `/inventory` → 5 caps (Blue Banana, Marlboro Olive, Pink Cola, Grey, Purple) × 12 pieces = 60, 400 EGP default, each shown with a cap icon in its color (editable). SELL (qty, price per piece, note) or KEEP (qty, note: gifts, samples, own use). Live stock per cap, totals (left / sold / kept / EGP in), history with search, filters and Undo, CSV of the sales log and of stock. Caps can be renamed and their price/starting stock changed. Data in `inventory_items` + `inventory_moves`, locked behind PIN-checked functions (`sql/inventory.sql`).
**Staff top bar:** Home · Stand · Dashboard · Inventory on all three staff pages.

**Team (anyone with the secret link):** `/dashboard#<key>` → live stats, the list of who submitted (tap a phone to WhatsApp them), search, CSV export, and the list of unused codes. View only.

**Staff (Fady, at the stand):** `/staff` → PIN → type in the code → ✅ valid (shows name/phone/IG) / ⛔ already used / ❌ fake → "Mark as used" → live stats (claimed / redeemed / left).

**Navbar (all public pages):** Home · Shop (with a SOON badge) · Insta. It hides when scrolling down, comes back on scroll up, and disappears during the game and on the win form.
**Strip:** a yellow scrolling ticker between the hero and the lineup: HIT OR SHIT? ❄ PLAY 90 SEC ❄ WIN A PRE‑ORDER PROMO CODE ❄ … (text in `STRIP` in config.js). Tapping it jumps to the PLAY button (from the shop too).
**Snow:** falling, swaying snow over the public pages (`snow.js`, `SNOW` in config.js). Off during the game and win form and for reduced-motion users.
**Shop (`/shop`):** a "COMING SOON" poster for Drop 01 plus four mystery product teasers. No prices and no checkout yet. CTAs: play the game, follow on Instagram.

## 4. Game spec
- **Controls:** drag anywhere (touch or mouse), or arrow keys / A, D.
- **Falling items:** caps = +1, golden cap = +3 (6% of spawns), corporate junk = lose a life. Junk is ties, briefcases, alarm clocks, emails, charts, and stickers saying MONDAY, 9 TO 5, PER MY LAST EMAIL, DRESS CODE, KPIs, CIRCLE BACK, BE PROFESSIONAL.
- **Difficulty:** spawns speed up from every 0.70 s to every 0.30 s. Fall speed goes from 30% to 62% of the screen height per second. The share of junk rises from 30% to 42%.
- **Speed-up:** after 30 s (`HARD_AFTER_SECONDS`) a "SPEED UP! 🔥" pops up and everything ramps to 60% faster (`HARD_BOOST`) over the next 20 s: items fall faster and spawn more often.
- **Lives:** 3 (shown as 🧢). **Length:** 90 s. **Win:** the moment score reaches `TARGET` (35), the round ends and you win.
- **Feedback:** "HIT" / "SHIT!" pop-ups, screen shake, vibration on junk (Android), Web Audio sound effects (incl. an original 8-bit "you died" jingle on losing), mute toggle.

## 5. Brand
- **Colors:** French Blue `#23427D` (base), Canary Yellow `#FCFC62` (accent and headlines), Light Blue `#A6CFD5`, Black `#070707`.
- **Type:** Archivo Black for headlines (heavy, tilted, shouted), Inter for body text.
- **Logo + icons:** the logo mark (`logo.png`, navbar copy `logo-96.png`) sits on a white round sticker in the navbar, with the wordmark beside it on wide screens. Browser tab: `favicon.ico` / `favicon-16.png` / `favicon-32.png`; home screen: `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` via `site.webmanifest`. On every page.
- **Look:** sticker-slap cards with hard black shadows, the glitched "S" in the logo, blue and yellow blocks.
- **Mess layer (`mess.js`, public pages only):** every visit is a little different. Random tilts on stickers, buttons and cards; wobbly logo letters; hand-drawn edges; rule rows in random sticker colors; marker scribbles; print grain; doodles in the margins (only peeking in from the edges on phones). Staff and dashboard stay clean.
- **Voice:** bold, cheeky, loud. Short lines and wordplay, with zero corporate polish.
- **Taglines** (rotate under the logo and appear as a sticker wall on the landing page; also used on screens):
  - Head's Up. Standards Down. *(default hero line, share text)*
  - Wear Your Bad Influence. *(win screen)*
  - Sorry, We Don't Do Serious. *(lose screen)*
  - Make Bad Choices Look Good. *(code screen)*
  - Zero Fucks Given. Full Caps Worn. *(rotation only; hidden when `CLEAN_MODE: true`)*
  - Mind Your Head, Not Your Business. *(game countdown)*
- **Manifesto:** "Short time. Good times. We're here for a short time, not for a long time. Let your hair down and start having life."

## 6. Architecture
```
Static site (Vercel)                 Supabase (Postgres)
├─ index.html   game + flow   ──RPC──▶ codes_left()          public
├─ staff.html   redeem tool   ──RPC──▶ claim_code(...)       public
├─ config.js    keys + tuning          check_code(code,pin)  PIN
├─ vercel.json  headers/cleanUrls      redeem_code(code,pin) PIN
└─ robots.txt                          staff_stats(pin)      PIN
```
- **No framework and no build step.** It's plain HTML, CSS and JS with a canvas game. It loads fast on festival 4G.
- **Data:** one table, `promo_codes`, holds 200 pre-seeded codes. The same row also stores the lead's details once the code is claimed. Settings live in `app_settings` (`staff_pin`, `min_score`).
- **Security:** RLS is on with no policies, so the public key can't read the tables. Everything goes through `SECURITY DEFINER` functions.
- **No double-issuing:** `claim_code` uses `FOR UPDATE SKIP LOCKED`, so two people winning at the same moment can't get the same code.
- **Anti-abuse:** one code per phone number (Egyptian `+20`, `0020` and `0` prefixes count as the same number). The server rejects a score below `min_score` or above 400, and a play time under 20 s (the fastest realistic win is ~30 s). Codes are only worth anything in person at the stand.
- **Known limit:** someone technical can fake a win by calling the RPC directly. We accept that because of the one-per-phone rule, in-person redemption and the 200 cap.
- **Demo mode:** when `config.js` has no Supabase keys, the site uses fake codes and saves nothing. A "DEMO" tag shows in the corner.

## 7. Config (`config.js`)
| Key | Default | Notes |
|---|---|---|
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | empty | The anon key is public by design. Keep it in the file, not in env vars (a static site can't read those). |
| `TOTAL_CODES` | 200 | Must match the seed count in `supabase.sql`. |
| `GAME_SECONDS` | 90 | |
| `TARGET` | 35 | Must match `min_score` in `app_settings`. |
| `LIVES` | 3 | |
| `DISCOUNT_LABEL` | "pre-order discount" | e.g. "15% OFF your pre-order" |
| `TAGLINES` | 6 lines | |
| `CLEAN_MODE` | false | true hides the F-word line. |

## 8. Out of scope for the beta
Online checkout or payments, a product catalog, user accounts, a leaderboard, a Google Sheets sync (n8n can come after the festival), email/SMS sending, and an Arabic version.

## 9. Launch checklist
1. Supabase: run `supabase.sql` and change `staff_pin`.
2. Paste the keys into `config.js` and set `DISCOUNT_LABEL`.
3. Deploy to Vercel. Connect the GitHub repo so it auto-deploys on push.
4. Phone test: win, claim, then check and redeem on `/staff`. Then reset the test rows (SQL in SETUP.md).
5. Print the QR code for the production URL: "PLAY 90 SEC → WIN A PRE-ORDER DISCOUNT".

## 10. Tuning during the festival
- Almost nobody wins → lower `TARGET` and `min_score` together.
- Everyone wins → raise both.
- Family-heavy crowd → `CLEAN_MODE: true`.
- More codes → add rows by re-running the seed loop with a higher count, and update `TOTAL_CODES`.

## 11. After the festival
Export the leads to CSV and follow up on WhatsApp with anyone who claimed but didn't redeem. Then grow the beta into the full drop site with real pre-orders.
