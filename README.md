# Capshit
Capshit website

## Cap pages

Every cap in the lineup has its own page at `capshit.vercel.app/cap/<name>`
(for example `/cap/blue-banana`). Tapping a cap in the shop (or in the group photo) opens it. The page
shows the cap's photos (swipe, arrows or thumbnails), price, an add-to-cart button,
and the other caps underneath. Caps, prices and descriptions still come from HQ.

### Adding photos

1. Upload the pictures to the `assets/caps/` folder on GitHub
   (square photos look best, e.g. `blue-banana-1.jpg`, `blue-banana-2.jpg`).
2. In `config.js`, list them under the cap's name in `PHOTOS`, lowercase with dashes:
   `"blue-banana": ["assets/caps/blue-banana-1.jpg", "assets/caps/blue-banana-2.jpg"],`
3. The first photo is the main one; it also replaces the drawing on the lineup card and in the cart.

A cap with no photos keeps showing the drawn cap. The Xmas cap stays a mystery until it goes live.

Phones load smaller copies of each photo from `assets/caps/480/`, `768/` and `200/` (thumbnails).
If a new photo has no small copies yet, the site quietly uses the full-size photo instead, so nothing
breaks; the small copies just make phones faster. Ask Claude to "make the phone sizes for the new cap photos".

## Phones

Everything phone-specific lives in the `@media (max-width:767px)` block at the end of `assets/site.css`
and in the `PHONE` branches of `assets/site.js`; desktop uses the rules above it and is unchanged.

## Pages

| Page | File | What's on it |
|---|---|---|
| Home `/` | `index.html` | hero, the two tapes, a lineup teaser (group photo), Xmas drop, the tree, how pre-orders work |
| Shop `/shop` | `shop.html` | every cap; each cap's page `/cap/<name>` is served by this file too |
| About `/about` | `about.html` | who we are, taglines, the gang |

All three share `assets/site.css` and `assets/site.js` (cart, checkout, catalog, cap pages, tree, snow).

