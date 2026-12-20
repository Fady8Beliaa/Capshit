# cap'S,hit HQ: setup

HQ is the private staff app: usernames + passwords, members and roles, the Cashier (baskets, source, event, payment, promo codes, tags, notes, undo), Stock (caps, costs, restocks, lost/found), Money (expenses with receipts, other income, partner money, cash counts), the dashboard with both profits, Reports (monthly P&L + CSV exports), the special-order Pipeline, the activity log and Settings.
It lives in this `hq/` folder and runs as its **own Vercel project**. The public site (game, /staff, /dashboard, /inventory) keeps working as before.

## 1. Database (Supabase)

Follow **`supabase/kit/RUN-ON-LIVE.md`** exactly. In short: back up the tables as CSV, turn **off** "Allow new users to sign up", then run `01` → `90` → `10` → `11` → `14` → `90`, create the 3 admin logins in Authentication → Users, and run `12`.

Also: **rotate the Supabase secret key** (the old one was pasted in a chat). Project Settings → API Keys.

## 2. Vercel project for HQ

Vercel → **Add New → Project → Import "Capshit"** (a second project from the same repo):

| Setting | Value |
|---|---|
| Project name | `capshit-hq` |
| Root Directory | **`hq`** (click Edit and pick the folder; without it the build says "No Next.js version detected") |
| Framework | Next.js (picked automatically once the root is `hq`) |

Environment variables:

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://yztqwcczsqmwnxvdmzcs.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_...` key |
| `SUPABASE_SECRET_KEY` | the **new** secret key (server only, never in the repo) |
| `NEXT_PUBLIC_SITE_URL` | the public site address, e.g. `https://capshit.vercel.app` |

Deploy. Every push to `main` redeploys both projects. Then put the HQ address in the public site's `config.js` → `HQ_URL`: a **🚀 HQ** button appears on /staff, /dashboard and /inventory.

## 3. First sign-in

Fady, Youssef and Ibrahim sign in with the username (`fady`, …) and the password set in Supabase, and pick their own password.

Then, as an admin:
1. **Stock → Edit on each cap → Cost per piece.** Real profit needs it, and restocks are refused until it's set. The dashboard warns until every cap has one.
2. **Settings → Payment methods → Opening** balance for each (what was in it on day one), and set the next event to **Active**.
3. **Members → New member** for staff: username, name, role, temporary password. They pick their own at first sign-in.
4. Optional but recommended: run `supabase/kit/13-hq-label-old-sales.sql`. The old PIN-page sales then count as orders (so *Average order* is right), get the MUST Winter Festival event, and get a payment method from their note.

## Rules worth knowing

- 5 wrong passwords lock a username for 15 minutes.
- Members are deactivated, never deleted. A login nobody switched on (e.g. a public sign-up) shows as Deactivated and can't do anything.
- Staff see the Cashier and a small dashboard, only their own sales, and can undo only their own sales from today. No costs, profit, members, activity or settings.
- Nothing is ever deleted: undo = void with a reason, lists are archived. Every change is in the activity log, which nobody can edit.
- Promo discounts aren't automatic: HQ checks the code when you save (won, not used) and marks it used; staff type the discounted price.

## Install HQ on a phone

HQ can be installed like an app (its own icon, opens full screen, no browser bars):

- **iPhone (Safari):** open HQ → Share → **Add to Home Screen** → Add. HQ also shows these steps under **Install HQ app** on the sign-in page and in the menu.
- **Android (Chrome):** open HQ → tap **Install HQ app** in the menu (or Chrome's ⋮ → **Install app**).
- **Laptop (Chrome/Edge):** the install icon in the address bar, or **Install HQ app** in the sidebar.

The button disappears once HQ is installed. Signing in works the same; the app always shows the live data.
