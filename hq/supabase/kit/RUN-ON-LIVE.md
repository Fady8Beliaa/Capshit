# Run on LIVE: the exact order

Tested on a copy shaped like the real live database (19 Dec): pre-check all OK, numbers and fingerprint identical after every step, safe to run twice.

**Before you start**
- Back up: Supabase → Table Editor → **Export → CSV** for `app_settings`, `promo_codes`, `inventory_items`, `inventory_moves`. (`promo_codes_reserve` doesn't exist on live: skip it.)
- Authentication → Sign In / Providers → turn **off** "Allow new users to sign up".

**SQL Editor, one file at a time (New query → paste → Run):**

| # | File | What you should see |
|---|---|---|
| 1 | `01-precheck-live.sql` | Every row **OK**, and "no (good, first install)". Anything else: stop and send it to Claude. |
| 2 | `90-verify-numbers.sql` | Two tables. **Screenshot them.** |
| 3 | `10-hq-install.sql` | `HQ installed · 5 · 4 · 7 · 0` |
| 4 | `11-hq-storage.sql` | `receipts · false · 5242880` |
| 5 | `14-hq-fixes.sql` | `fixes applied` |
| 6 | `90-verify-numbers.sql` | **Exactly the same** as the screenshot from step 2. |
| 7 | Authentication → Users → **Add user → Create new user** (tick Auto Confirm) for `fady@hq.capshit.local`, `youssef@hq.capshit.local`, `ibrahim@hq.capshit.local` | Three users listed |
| 8 | `12-hq-admins.sql` | Fady, Ibrahim, Youssef as **admin**, active |
| 9 | Optional: `13-hq-label-old-sales.sql`, the PREVIEW part first, then APPLY | "Labelled N old entries" |

**Never run on live:** `00-baseline-current.sql`, `00b-after-import.sql`, `capshit-database-FULL.sql` (they describe what live already is).

## What `14-hq-fixes.sql` changes in the kit

1. **New logins start inactive.** The kit made every new login an active staff member. If public sign-ups were ever on, a stranger could sign up and use the Cashier. Now `12` activates the admins, and admins activate everyone else in Members.
2. **Costs don't stick at 0.** Sales logged before a cap has a cost were stamped 0 EGP forever, which overstates profit. Setting the opening cost now fixes them too.
3. **Restock needs the opening cost first.** Otherwise the average cost mixed in 0 EGP for the caps already in stock.
4. **`codes_won()`** added. Live never had it; the site's "🏆 X people already won" line uses it.

## Notes on the kit's README

- Live has **no** `promo_codes_reserve` table and no `codes_won` (`drop.sql` never applied). The real reason: live's `promo_codes.id` is "generated always". `sql/drop.sql` is now fixed for that.
- After `13`, the old `/inventory` page can't undo the entries it labelled. Undo them in HQ instead.
- Cap costs and payment-method opening balances are set in HQ by an admin (they need a signed-in admin, so the SQL Editor can't do it).

## Shop + pre-orders + 🔔 (run BEFORE the new homepage goes live)

The new homepage and HQ's Pre-orders page and bell need these. Run them in order, after everything above:

| # | File | What you should see |
|---|---|---|
| 1 | `90-verify-numbers.sql` | Screenshot it. |
| 2 | `20-hq-preorders.sql` | `pre-orders installed · true · 1` |
| 3 | `21-hq-notifications.sql` | `notifications installed · 2000` |
| 4 | `22-hq-settings.sql` | `shop settings installed` |
| 5 | `90-verify-numbers.sql` | Sales, money and code numbers the same as step 1. Only the cap count goes up by 1 (the new **Xmas Edition** cap, coming soon, 0 stock). |

Tested on the live-shaped copy: safe to run twice. `20` sets every 400 EGP cap's “was” price to 800 (the launch sale) and adds the Xmas cap; nothing else changes.

After this, in HQ: **Settings → Website shop** (pre-orders open, game-code %, Xmas countdown date), and **Stock → Edit** on each cap for what the website shows.

## No new game codes (run after 20–22)

| # | File | What you should see |
|---|---|---|
| 1 | `23-no-new-codes.sql` | `no new codes · 200 · <won> · <still usable>` |

Nobody can win a new code after this. Codes already won keep working on the website, at /staff, in the HQ Cashier and at pre-order pickup. Nothing about the codes changes. Switch it in HQ → Settings → Website shop.

## Fix the cap cost (208.5 EGP) everywhere

If "Real profit" looks too high, past sales were stamped with a wrong cap cost. Changing the cost
in HQ → Stock only fixes future sales. To fix the past too (SQL Editor, one at a time):

1. Back up: Table Editor → **Export → CSV** for `inventory_items`, `inventory_moves`, `stock_adjustments`.
2. `30-cap-cost-PREVIEW.sql`: read-only. One row per cap: cost now, caps sold/gifted, the costs on past entries,
   and `real_profit_change_egp` (how much Real profit goes down). **Screenshot it.**
3. `31-cap-cost-APPLY.sql`: sets every current cap to 208.5 EGP and re-costs their past sales, gifts and
   stock losses. You should see every current cap at **208.50** with **0** entries at a different cost.
   Caps marked "coming soon" (Xmas Edition) are left as they are.
4. Refresh HQ: Dashboard and Reports now use 208.5 per cap.
5. New caps: set their own cost in HQ → Stock (edit the cap → Cost per piece) before their first sale.

Not touched: restocks (what you actually paid) and their Stock expenses, prices, quantities, money.
Safe to run twice. For a different cost, change `208.5` at the top of both files.


## Delivery + returns (run after 20–23, staging first)

1. Back up (Table Editor → export CSV): `preorders`, `orders`, `inventory_moves`, `expenses`, `other_income`.
2. Run `90-verify-numbers.sql` and screenshot the table.
3. Run `24-hq-delivery.sql`. Safe to re-run.
4. Run `90-verify-numbers.sql` again. Every row must match the screenshot, except one new
   row, "4 money · Courier cash (COD) · 0.00".
5. In HQ → Settings → Delivery: check the areas and the 80 EGP fee, then add your couriers
   (and link a courier to a staff login so they get "My runs").

The website and HQ both work before this is run (the old checkout and no Delivery section);
the new delivery checkout, tracking steps and HQ screens switch on as soon as it's in.

## Return windows (run after 24)

Run `25-returns-windows.sql`. Production defects: 30 days from delivery. Change of mind,
wrong cap and damaged in delivery: 14 days. It replaces one function and changes no
numbers, so no verify run is needed. Safe to re-run.

## My profile (any time)

Run `26-hq-profile.sql`. It adds three optional profile fields (bio, phone, avatar colour)
and two functions so each member can edit their own profile in HQ → My profile (tap your
name). Changes no numbers. Safe to re-run.

## Fix permissions (if the website shows the old checkout / one-line tracking)

Run `27-fix-permissions.sql`. Only grants: gives the website and HQ back their access to the
delivery, returns and profile functions. The last table should say `true` on every row.

## Edit orders + courier role (run after 24, in this order)

1. `28-hq-edit-orders.sql`: lets admins edit an order's name, phone, area, address, landmark,
   maps link, best time and note (Online orders → ✎ Edit, or the delivery drawer).
2. `29-hq-courier-role.sql`: adds the Courier role (Members → Edit → Role). Couriers only see
   "My runs" and can't use the Cashier; link their login in Settings → Delivery → Couriers.

Both change no numbers and are safe to re-run.

## Refresh + delivery numbers (run after 29, in this order)

1. `30-hq-refresh.sql`: puts back the newest version of everything older files (20–23) can
   overwrite if they are run again. Safe any time; run it whenever Online orders loses its
   ✎ Edit / → Delivery buttons. Last row should say **true**.
2. `31-hq-delivery-numbers.sql`: a delivered order's sale can't be voided in the Cashier (use
   Returns), and admins can mark the cash as already handed over. Last row: "delivery numbers locked".

Both change no data and no numbers.

## No pickup (run after 24)

`32-hq-no-pickup.sql`: pickup isn't offered any more. Hides the Pickup method, sets the fee to 0 on
any pickup run that is still open, and lists any delivered pickup run that booked a fee (empty = all good).

## Sold out + free delivery with a promo code (run after 24)

`33-hq-stock-and-promo.sql`: the website can't take an order for more caps than are free (stock
left − reserved − waiting orders), sold-out caps show "Sold out", and an order with a promo code gets
free delivery. Last row: "sold out guard on" and how many caps are sold out right now.
