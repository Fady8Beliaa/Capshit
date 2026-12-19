# cap'S,hit database: HQ install kit

Tested on Postgres 16 against a replica rebuilt from your real SQL history (setup + `01` → `07`, in order, with sales and game claims in between).

## The golden rule

**Live only ever gets add-only files.** Never run `00-baseline-current.sql` or `capshit-database-FULL.sql` on live: they describe what live *already is*.

## What's in the box

| File | Where | What it does |
|---|---|---|
| `capshit-database-FULL.sql` | Fresh / staging project | **The one clean file:** today's database + HQ + receipts storage |
| `00-baseline-current.sql` | Fresh / staging | Today's live database only (merged `supabase.sql` + `01`–`05`), schema only |
| `00b-after-import.sql` | Fresh / staging | After CSV import: moves id counters past imported rows |
| `01-precheck-live.sql` | **Live** | Read-only. Checks that live matches your files before HQ touches anything |
| `10-hq-install.sql` | Staging, then **live** | All of HQ. Add-only, safe to re-run |
| `11-hq-storage.sql` | Staging, then **live** | Private `receipts` bucket (admins only) |
| `12-hq-admins.sql` | Staging, then **live** | Makes Fady, Youssef and Ibrahim admins |
| `13-hq-label-old-sales.sql` | Optional, after 10 | Labels old PIN-page sales (MUST Winter Festival, payment method from the note) |
| `90-verify-numbers.sql` | Anywhere | Read-only. Prints your numbers + a fingerprint; compare before and after |

## Path A: staging first (do this first)

1. Supabase → **New project** `capshit-staging` (free plan allows 2).
2. On **live**: Table Editor → export each table to CSV: `app_settings`, `promo_codes`, `promo_codes_reserve`, `inventory_items`, `inventory_moves`.
3. On **live**: run `90-verify-numbers.sql` and save the result.
4. On **staging**, SQL Editor: run `00-baseline-current.sql`, then `delete from app_settings;`.
5. On **staging**, Table Editor: import the 5 CSVs, in the order listed in step 2.
6. On **staging**: run `00b-after-import.sql`, then `90-verify-numbers.sql`. **The fingerprint must equal live's.**
7. On **staging**: run `10` → `11` → create the 3 users (see `12`) → `12` → `90` again (same fingerprint).
8. Point a copy of HQ at staging and test for a day.

## Path B: live (after staging passes)

1. Export all 5 tables to CSV again (your backup; the free plan has none).
2. Run `01-precheck-live.sql`. Every row must say **OK**. Anything else: stop and send it to Claude.
3. Run `90-verify-numbers.sql` and save the result.
4. Run `10-hq-install.sql`, then `11-hq-storage.sql`.
5. Run `90-verify-numbers.sql`. **Every number and the fingerprint must be identical.**
6. Authentication → Users → add `fady@hq.capshit.local`, `youssef@…`, `ibrahim@…` (Auto Confirm), then run `12-hq-admins.sql`.
7. Optional: run the PREVIEW part of `13`, check it, then the APPLY part.
8. In HQ: set each cap's cost once (`hq_set_opening_cost`) and each payment method's opening balance.

## What changes for the old pages

- `/`, the game, `/staff` and `/dashboard`: nothing changes.
- `/inventory` keeps working, now on HQ's stock math: restocks count, voided sales are ignored, and **Undo hides an entry instead of deleting it**. Both pages always show the same numbers.
- The public key can call exactly the same functions as before and read no tables.

## What I verified

- Install, and install again: numbers and fingerprint identical. The same holds after the labeling script.
- Staging built from baseline + CSV import = same fingerprint as live.
- Every profit total and every payment-method balance was recomputed independently from raw rows: exact match.
- Staff can't see costs, expenses, profit, balances, other people's sales or the activity log, can't promote themselves, and can't void others' sales or old sales.
- A new user is always staff, even if sign-up data says "admin".
- The last admin can't be demoted. The activity log can't be edited, even by admins.
- Stock can't go negative from either page. Promo codes can't be used twice. A restock's expense can only change through the restock.
- `05-drop.sql` still works after HQ.

Found along the way: your live `promo_codes.id` must be "generated **by default**" (not "always" as in the first setup file), otherwise `05-drop.sql` couldn't have run. The baseline matches that.

---

## For Claude Code: HQ database API

**Auth:** username `x` ↔ email `x@hq.capshit.local` (keep the domain in an env var). Sign-in runs in a server action:

1. `rpc('hq_auth_locked', {p_username})` with the **secret key**. If true, refuse.
2. `signInWithPassword`.
3. `rpc('hq_auth_attempt', {p_username, p_ok, p_user_id})` with the **secret key**.

Create members with `auth.admin.createUser({email, password, email_confirm: true, user_metadata: {username, display_name}})` (secret key, server only). Then set role and titles with `hq_set_member` **as the signed-in admin**, so the log shows who did it. Deleting Auth users is blocked on purpose: deactivate instead. After a password change, call `hq_password_changed()`.

**Everyone signed in (each function checks the role itself):**

| Function | Returns / does |
|---|---|
| `hq_me()` | Profile, or null if inactive |
| `hq_cashier_state()` | Caps (left, total, sold, kept; cost for admins only), sources, events, payment methods, tags, `my_day`, `units_sold_today`, history (admins all, staff own) |
| `hq_sell(p_kind, p_lines, p_source_id, p_event_id, p_pay_method_id, p_promo_code, p_tag_ids, p_note, p_customer_name, p_customer_phone, p_lead_id)` | `p_lines = [{item_id, qty, price}]`. Status: `ok` (+`order_id`, `total`) · `invalid` (+`field`) · `not_enough` (+`item_id`, `left`) · `promo_not_found` · `promo_used` · `forbidden` |
| `hq_void_order(p_order_id, p_reason)` | Staff: own orders, same Cairo day only |
| `hq_password_changed()` | Clears the first-sign-in flag |

**Admins only:**

| Function | Does |
|---|---|
| `hq_summary(p_from, p_to)` | The whole dashboard: totals (both profits), all-time, cash by method, by day, month, source, event, category and payment method, caps, staff, promo, partners, pipeline, recent activity |
| `hq_pnl(p_from, p_to)` | Monthly P&L rows |
| `hq_restock(p_item, p_qty, p_cost, p_pay_method_id, p_paid_by, p_supplier, p_date, p_note, p_receipt_path, p_tag_ids)` / `hq_void_restock(id, reason)` | Stock + Stock expense + average cost, in one step |
| `hq_adjust_stock(p_item, p_qty, p_reason, p_note)` / `hq_void_adjustment` | Lost (−) or found (+) pieces |
| `hq_set_opening_cost(p_item, p_cost)` | Go-live cost, stamped on old sales |
| `hq_label_sale(p_move_id, …)` | Fix the source, event, method, note or tags of any sale (amounts never change) |
| `hq_void_move(p_move_id, p_reason)` | Undo an old PIN-page entry |
| `hq_count_cash(p_method, p_counted, p_note)` | Records a count against the expected balance |
| `hq_set_member(…)` | Role, titles, partner flag, active (`last_admin` guard) |

**Direct table access (admins, via RLS):** select on all HQ tables. Insert and update on `expenses`, `other_income`, `partner_moves`, `events`, `sources`, `payment_methods`, `money_categories`, `tags`, `taggings`, `pipelines`, `pipeline_stages`, `leads`, `lead_activities`, `inventory_items`. Delete only on `taggings` and empty `pipeline_stages`. Everything else is voided (`voided_at`, `voided_by`, `void_reason`) or archived (`archived_at`). Staff get **no** direct table access: RPCs only.

**Pipeline:** move a card = `update leads set stage_id`. The trigger logs it in `lead_activities` and requires `lost_reason` for Lost. Won = call `hq_sell(..., p_lead_id)`; the card moves to Won automatically.

**Receipts:** upload to bucket `receipts` (private). Store the path in `receipt_path`, and show it with `createSignedUrl`.
