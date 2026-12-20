// ===== cap'S,hit — site config =====
// Paste your Supabase project URL + anon/publishable key here.
// Leave them empty to run in DEMO MODE (fake codes, nothing saved).
window.CAPSHIT_CONFIG = {
  SUPABASE_URL: "https://yztqwcczsqmwnxvdmzcs.supabase.co",        // e.g. "https://abcd1234.supabase.co"
  SUPABASE_ANON_KEY: "sb_publishable_DyjllVapBDC11C7pJUf8OA_K9OR9WYu",    // Project Settings → API → anon / publishable key

  TOTAL_CODES: 200,          // must match the number seeded in supabase.sql
  GAME_SECONDS: 90,          // round length
  TARGET: 35,                // score needed to win (must match min_score in supabase.sql)
  LIVES: 3,                  // corporate junk hits before you're out
  HARD_AFTER_SECONDS: 30,    // after this many seconds the game speeds up ("SPEED UP!")
  HARD_BOOST: 0.6,           // how much faster: 0.6 = up to 60% faster (reached 20 s later)

  DISCOUNT_LABEL: "pre-order discount", // e.g. "15% OFF your pre-order"
  IG_URL: "https://www.instagram.com/cap.s.hit/",
  IG_HANDLE: "@cap.s.hit",

  // Brand lines — rotate under the logo + sticker wall on the landing page
  TAGLINES: [
    "Head's Up. Standards Down.",
    "Wear Your Bad Influence.",
    "Sorry, We Don't Do Serious.",
    "Make Bad Choices Look Good.",
    "Zero Fucks Given. Full Caps Worn.",
    "Mind Your Head, Not Your Business.",
  ],
  CLEAN_MODE: false,         // true = hide the line with the F-word (e.g. family-heavy crowd)

  // Scrolling strip under the navbar (set STRIP: false to hide it)
  STRIP: ["HIT OR SHIT?", "PLAY 90 SEC", "WIN A PRE‑ORDER PROMO CODE", "ONLY 200 CODES", "WINTER FESTIVAL · 13–15 DEC"],
  SNOW: true,                // falling snow on the public pages (off during the game)

  // Hype under the PLAY button (all real numbers, nothing faked)
  SHOW_LEFT_UNDER: 25,       // "⚠️ Only N codes left" appears once the REAL count drops to this
  HYPE_MIN_WINNERS: 5,       // show "🏆 X people already won one" once at least this many really won

  // Staff app (HQ). Paste its Vercel address to show an "Open HQ" button on /staff, /dashboard and /inventory.
  HQ_URL: "https://capshit-hq.vercel.app",
  INVENTORY_PAGE: false,     // old PIN /inventory page. false = hidden (sales go through HQ). To bring it back: set true AND remove the two /inventory redirects in vercel.json.
};
