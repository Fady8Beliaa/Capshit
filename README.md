# Capshit
Capshit website

## Cap pages

Every cap in the lineup has its own page at `capshit.vercel.app/cap/<name>`
(for example `/cap/blue-banana`). Tapping a cap on the home page opens it. The page
shows the cap's photos (swipe, arrows or thumbnails), price, an add-to-cart button,
and the other caps underneath. Caps, prices and descriptions still come from HQ.

### Adding photos

1. Upload the pictures to the `assets/caps/` folder on GitHub
   (square photos look best, e.g. `blue-banana-1.jpg`, `blue-banana-2.jpg`).
2. In `config.js`, list them under the cap's name in `PHOTOS`, lowercase with dashes:
   `"blue-banana": ["assets/caps/blue-banana-1.jpg", "assets/caps/blue-banana-2.jpg"],`
3. The first photo is the main one; it also replaces the drawing on the lineup card and in the cart.

A cap with no photos keeps showing the drawn cap. The Xmas cap stays a mystery until it goes live.

