# cap'S,hit HQ: setup (phases 1 and 2)

HQ is the private staff app: sign-in with usernames, members and roles, the activity log, Settings lists and Cashier v2.
It lives in this `hq/` folder and runs as its **own Vercel project**. The public site (game, /staff, /dashboard, /inventory) keeps working exactly as before.

Do the steps in order. Steps 1 to 3 touch nothing live.

## 1. Before anything

1. **Rotate the Supabase secret key.** The old `sb_secret_...` was pasted in a chat, so treat it as leaked.
   Supabase → Project Settings → API Keys → revoke it → create a new secret key. Keep it for step 4 only.
2. **Back up.** Supabase → Table Editor → for each of `promo_codes`, `inventory_items`, `inventory_moves`, `app_settings`: **Export → CSV**. Keep the files.

## 2. Try it on staging first (PRD rule)

1. Create a second, free Supabase project called `capshit-staging`.
2. In its SQL Editor, run in this order: your original `supabase.sql`, then from the repo `sql/early-win.sql`, `sql/dashboard.sql`, `sql/staff-list.sql`, `sql/inventory.sql`, `sql/restock-2026-12-15.sql`, `sql/fix-green-olive.sql`, and last **`hq/supabase/001_hq_foundation.sql`**.
3. Do steps 3 to 6 below against staging, run the test day (section 7), and only then repeat on the live project.

## 3. Supabase settings (each project)

- Authentication → Sign In / Providers → **turn off "Allow new users to sign up"**. Only admins create accounts in HQ.
- Run **`hq/supabase/001_hq_foundation.sql`** in the SQL Editor. It only adds tables and columns, never changes an existing sale, and is safe to run twice. The last lines list the new tables.

## 4. Vercel project for HQ

Vercel → **Add New → Project → Import "Capshit"** again (a second project from the same repo):

| Setting | Value |
|---|---|
| Project name | `capshit-hq` |
| Root Directory | **`hq`** |
| Framework | Next.js (auto) |

Environment variables (Settings → Environment Variables):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | your project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_...` key |
| `SUPABASE_SECRET_KEY` | the **new** secret key from step 1 (server only, never in the repo) |
| `SETUP_CODE` | any long random text, 12+ characters |
| `NEXT_PUBLIC_SITE_URL` | the public site address, e.g. `https://capshit.vercel.app` |

Deploy. Every push to `main` then redeploys both projects.

## 5. Create the three admins

1. Open `https://<hq-address>/setup`.
2. Create **fady** (titles Administrator, Technician), **youssef** (Partner) and **ibrahim** (Partner). Each person types their own password. Setup closes by itself once 3 admins exist.
3. In Vercel, **delete `SETUP_CODE`** and redeploy.

## 6. Add staff

Sign in → **Members → Add member**: username, name, role **Staff**, a temporary password. They must change it at first sign-in.
5 wrong passwords lock a username for 15 minutes. Members are never deleted, only deactivated.

Then put the HQ address in the public site's `config.js` → `HQ_URL`. An **🚀 HQ** button appears on /staff, /dashboard and /inventory.

## 7. Test day (gate before phase 3)

On staging, 3 admins + 1 staff, on phones:

- Staff: sign in, change password, sell a basket (source, event, payment, promo, tag, note), keep one, undo their own sale.
- Staff can't see money totals, Members, Activity or Settings, and only sees their own sales.
- Admin: History filters (source, event, payment, tag, staff), both CSVs, Settings lists, Activity log shows every step with names.
- Stock never goes below 0, even from two phones at once.

When it all matches, repeat steps 3 to 6 on the live project. After a good live event, `/inventory` can redirect to HQ.

## What changes on the old pages

- `/inventory` keeps working with the PIN. Its **Undo** now *voids* an entry (kept, marked void, logged) instead of deleting it, and voided entries no longer count.
- Old-page entries show in HQ as "Staff PIN (old page)".
- Promo discounts aren't applied automatically: HQ checks the code, marks it used, and staff type the discounted price.
