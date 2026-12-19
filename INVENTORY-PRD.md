# cap'S,hit: Stand Inventory (`/inventory`), PRD

**Status:** live on `main` · **Owner:** cap'S,hit team · **Last updated:** 19 Dec 2026

---

## 1. Summary

A private, phone-first page that lets stand staff log every cap that leaves the stand: **sold** (with price and a note) or **kept** (gifts, samples, own use). It always shows how many of each cap are left and how much money came in. Everything can be filtered and downloaded as a spreadsheet (CSV).

It is a plain HTML page like the rest of the site (no framework, no build step). Data lives in Supabase, locked behind the staff PIN.

## 2. Who uses it

| User | Needs |
|---|---|
| **Stand staff** (on their phone, during the festival) | Log a sale in a few taps, see what's left, add a note (customer, payment method, promo code used). |
| **Owner** | See sales per cap and per day, fix mistakes, adjust stock and prices, export to Excel. |

Nobody else can see it: no PIN, no data.

## 3. Goals and non-goals

**Goals**
- Logging a sale takes **under 10 seconds** on a phone.
- Stock can **never go negative**, even if two phones sell the last piece at the same time.
- Every movement is in a **history with a note**; mistakes can be undone.
- Numbers are exportable to **CSV** for any filter.

**Non-goals (for now)**
- Online checkout or payments (the Shop page is "coming soon").
- Per-size or per-variant stock (one stock number per cap).
- Separate staff accounts (one shared staff PIN).
- Automatic link between a promo code and a sale (staff write the code in the note).

## 4. Current stock (after the 15 Dec restock and fix)

| Cap | Color | Total stock | Price |
|---|---|---|---|
| Blue Banana | `#2F5FB3` | 12 | 400 EGP |
| Marlboro Olive | `#6B7A3A` | 24 (12 + 12 restock) | 400 EGP |
| Pink Cola | `#F49AC1` | 12 | 400 EGP |
| Grey | `#8A8D91` | 36 (12 + 24 restock) | 400 EGP |
| Purple | `#7B4BB7` | 12 | 400 EGP |
| **Total** | | **96** | |

"Total stock" is everything that ever came in for that cap; **left = total − sold − kept**.

## 5. Features

### 5.1 Access
- Opens with the **staff PIN** (the same one as `/staff`). The PIN is kept for the browser tab, so moving between Stand, Dashboard and Inventory doesn't ask again.
- **Lock** button forgets the PIN on that phone.
- A wrong PIN shows "Wrong PIN." and nothing else.
- Top bar on all staff pages: 🏠 Home · 🧾 Stand · 📊 Dashboard · 📦 Inventory.

### 5.2 Overview
- Totals at the top: **Left · Sold · Kept · EGP in**.
- One **card per cap**: colored cap icon, name, "N / total left" (or **SOLD OUT**), a sold/kept bar, and sold · kept · EGP · price.
- Refreshes every **30 seconds** (paused while a sell/keep/edit panel is open), so several phones stay in sync.

### 5.3 Sell
- **💸 SELL** on a cap opens a panel: quantity (− / + buttons, capped at what's left), **price per piece** (pre-filled with the cap's price, editable for discounts) and a **note** (up to 500 characters).
- Shows the total before saving.
- If someone else sold the last pieces in the meantime, the sale is refused with how many are actually left.

### 5.4 Keep
- **🎁 KEEP** works like Sell, without a price: for pieces that leave stock without money (gifts, samples, own use). Note is optional.

### 5.5 Edit a cap (✎ edit)
- Change **name**, **default price**, **total stock** and **color** (color picker with live cap preview).
- Total stock can't be set below what's already sold + kept.
- Small restocks are done here: raise total stock (e.g. 36 → 48).

### 5.6 History
- Every sale and keep, newest first: SOLD/KEPT tag, cap icon, qty × cap, amount, note, date and time.
- **Undo** on any line (with a confirm); the pieces go back into stock.

### 5.7 Filters (all combine)
| Filter | Options |
|---|---|
| **Day** | 📅 All days · Today · Yesterday · each day that has entries (with counts) |
| **Cap** | 🧢 All caps · each cap with its icon and entry count |
| **Type** | All · 💸 Sold · 🎁 Kept |
| **Search** | Any text in the cap name or the note (e.g. "instapay", "HIT-", a customer name) |

When any filter is on, a line shows the totals for what's visible: "Showing: 5 sold · 2,000 EGP · 1 kept". Days follow the phone's clock.

### 5.8 Export (CSV, opens in Excel / Google Sheets)
- **⬇ CSV:** the history **exactly as filtered**: `date, time, cap, type, qty, price_per_piece_egp, total_egp, note`. File: `capshit-sales-YYYY-MM-DD.csv`.
- **⬇ Stock CSV:** one row per cap: `cap, color, starting_stock, sold, kept, left, default_price_egp, revenue_egp`. File: `capshit-stock-YYYY-MM-DD.csv`.
- Arabic text in notes is saved correctly in Excel.

## 6. Data model (Supabase)

**`inventory_items`**: one row per cap
| Column | Rule |
|---|---|
| `id` | auto |
| `name` | 1–60 characters |
| `start_qty` | total stock, 0–100,000 |
| `price` | default price per piece in EGP, ≥ 0 |
| `color` | hex color for the icon |
| `sort` | order on the page |

**`inventory_moves`**: one row per sale or keep
| Column | Rule |
|---|---|
| `item_id` | which cap |
| `kind` | `sold` or `kept` |
| `qty` | 1–1,000 |
| `price` | per piece, sales only, ≥ 0 |
| `note` | up to 500 characters |
| `created_at` | set by the server |

## 7. Server functions (all need the staff PIN)

| Function | Does | Answers |
|---|---|---|
| `inv_state(pin)` | Caps with sold/kept/revenue, plus full history | `ok` / `bad_pin` |
| `inv_add(pin, item, kind, qty, price, note)` | Log a sale or keep. Locks the cap row while checking stock | `ok` / `not_enough` (+ left) / `invalid` / `bad_pin` |
| `inv_delete(pin, move)` | Undo an entry | `ok` / `not_found` / `bad_pin` |
| `inv_update_item(pin, item, name, price, start_qty, color)` | Edit a cap | `ok` / `below_used` / `invalid` / `bad_pin` |

## 8. Security

- Both tables have row-level security on and **no public access**; the public site key can only call the four functions above, and each one checks the PIN first.
- The PIN is stored in `app_settings` (`staff_pin`), the same one `/staff` uses.
- `/inventory` is hidden from Google (`robots.txt` + `X-Robots-Tag: noindex` + no caching in `vercel.json`).
- The Supabase **secret key** is never used by the site or stored in the repo.

## 9. Operations

| Task | How |
|---|---|
| First install | Run `sql/inventory.sql` in the Supabase SQL Editor (safe to re-run). |
| Restock 15 Dec | `sql/restock-2026-12-15.sql` (+24 Grey) and `sql/fix-green-olive.sql` (+12 Marlboro Olive). Both already run; re-running changes nothing. |
| Small restock | ✎ edit → raise total stock. |
| New cap | Not in the page yet: needs a short SQL insert (ask Claude). |
| Change the PIN | `update app_settings set value = 'new-long-pin' where key = 'staff_pin';` (also changes `/staff`). |
| Daily report | Filter to the day → ⬇ CSV. |

## 10. Testing done

- SQL tested on Postgres 16: fresh install, re-run, upgrade from the older version, wrong PIN, overselling, negative price, bad input, and the public key blocked from the tables.
- Restock and fix scripts tested twice each, with sales logged before them kept intact.
- Page tested in a phone-sized browser: PIN, sell, discounted sale, keep, oversell block, edit with color, undo, every filter alone and combined, both CSVs, navigation. No errors.

## 11. Known limits and next ideas

- **One shared PIN**: no record of *which* staff member logged a sale. Next: a "staff name" field on each sale.
- **No "add new cap" button**: done by SQL today. Next: ➕ New cap in the page.
- **Restocks aren't in the history**: they just raise total stock. Next: a "📦 Restock" entry type so restocks show in the log and CSV.
- **No link to promo codes**: staff type the code in the note. Next: a code field that marks the code as used on `/staff` at the same time.
- **Undo is permanent**: the undone entry is deleted, not archived.
