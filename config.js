// ===== cap'S,hit — site config =====
// Supabase project URL + publishable key (public by design; never put the secret key here).
// Leave them empty to run in DEMO MODE (nothing is saved).
window.CAPSHIT_CONFIG = {
  SUPABASE_URL: "https://yztqwcczsqmwnxvdmzcs.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_DyjllVapBDC11C7pJUf8OA_K9OR9WYu",

  IG_URL: "https://www.instagram.com/cap.s.hit/",
  IG_HANDLE: "@cap.s.hit",

  // The scrolling yellow strip under the hero. Edit freely, keep them short.
  STRIP: [
    "pre-orders are open",
    "50% off: 800 → 400 EGP",
    "xmas edition dropping soon", "tap the santa hat 🎅",
    "Head's up. Standards down.",
    "decorate our tree, post it, tag us",
    "wear your bad influence",
    "Got a HIT- code? Use it at checkout",
    "Zero f*cks given. Full caps worn.",
  ],
  // Photos for each cap's page (capshit.vercel.app/cap/<name>). Upload the pictures to
  // assets/caps/ on GitHub, then list them under the cap's name, written lowercase with
  // dashes ("Blue Banana" -> "blue-banana"). The first photo is the main one and also shows
  // on the lineup card and in the cart. A cap with no photos shows the drawn cap instead.
  PHOTOS: {
    "blue-banana":    ["assets/caps/blue-banana-1.webp", "assets/caps/blue-banana-2.webp"],
    "marlboro-olive": ["assets/caps/marlboro-olive-1.webp", "assets/caps/marlboro-olive-2.webp"],
    "pink-cola":      ["assets/caps/pink-cola-1.webp", "assets/caps/pink-cola-2.webp"],
    "grey":           ["assets/caps/grey-front.webp", "assets/caps/grey-back.webp"],
    "purple":         ["assets/caps/purple-1.webp", "assets/caps/purple-2.webp"],
  },

  // The caps shown on the home page as best sellers, by name (lowercase, dashes), in order.
  BEST_SELLERS: ["grey", "marlboro-olive"],

  // Shown in the FAQ, terms, privacy and returns pages. Fill these in before those pages go live.
  LEGAL_NAME: "Cap'S,hit",
  BUSINESS_EMAIL: "info@capshit-eg.com",
  WHATSAPP: "+201557979161",   // phone + WhatsApp
  SHOW_WHATSAPP: true,        // true = show the WhatsApp number, links and icon on the site again

  SITE_NAME: "capshit.vercel.app",   // printed on the downloadable tree image
  CLEAN_MODE: false,         // true = no F-word sticker/line (family-heavy crowd)

  // Staff app (HQ): shows an "Open HQ" button on /staff and /dashboard.
  HQ_URL: "https://capshit-hq.vercel.app",
  INVENTORY_PAGE: false,     // old PIN /inventory page. false = hidden (sales go through HQ). To bring it back: set true AND remove the two /inventory redirects in vercel.json.
};
// Prices, caps, the Xmas cap, the promo % and "pre-orders open/closed" come
// from Supabase (shop_catalog), so you change them in HQ, not here.
