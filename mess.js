// ===== cap'S,hit — "we made a mess" layer =====
// Usage: <script src="mess.js" defer></script>  (public pages only, not staff/dashboard)
// Every visit gets a slightly different layout: random tilts, wobbly logo letters,
// hand-drawn edges, scattered doodles in the margins and a bit of print grain.
// Text stays readable; prefers-reduced-motion turns off the wiggle animation.
(() => {
  const R = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[(Math.random() * a.length) | 0];
  const Y = '#FCFC62', L = '#A6CFD5', K = '#070707', B = '#23427D', W = '#fff';

  // ---------- styles ----------
  const grain = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .38 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";
  const css = `
  html{background:#23427D ${grain} !important}
  body{background:transparent !important}
  .wrap{position:relative;z-index:1}
  body.focus .mess-doodles{display:none}
  .mess-doodles{position:absolute;left:0;top:0;width:100%;pointer-events:none;z-index:0;overflow:hidden}
  .mess-doodles > *{position:absolute}
  .mess-tilt{rotate:var(--mr,0deg)}
  .mess-hand{border-radius:var(--mh) !important}
  .mess-logo .ml{display:inline-block;translate:0 var(--my,0);rotate:var(--mr,0deg)}
  .mess-word{font-family:'Archivo Black','Arial Black',sans-serif;font-size:15px;padding:4px 8px;border:3px solid ${K};
    border-radius:8px;box-shadow:3px 3px 0 ${K};white-space:nowrap}
  .mess-doodles .mess-word, .mess-doodles .mess-tape, .mess-doodles svg{display:block}
  .mess-tape{width:70px;height:22px;background:rgba(166,207,213,.75);border:2px dashed rgba(7,7,7,.25)}
  /* rules list: each row a different sticker */
  .rules li.m-y{background:${Y};color:${K}} .rules li.m-y b{color:${B}}
  .rules li.m-l{background:${L};color:${K}} .rules li.m-l b{color:${B}}
  .rules li.m-w{background:${W};color:${K}} .rules li.m-w b{color:${B}}
  .rules li{border:3px solid ${K};box-shadow:4px 4px 0 ${K}}
  /* marker scribble under key words */
  .mess-scribble{position:relative;white-space:nowrap}
  .mess-scribble::after{content:"";position:absolute;left:-4px;right:-4px;bottom:-6px;height:10px;
    background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 10' preserveAspectRatio='none'%3E%3Cpath d='M2 6 C20 1 35 9 55 5 S90 2 118 6' fill='none' stroke='%23FCFC62' stroke-width='3.5' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat;background-size:100% 100%}
  @keyframes mess-wiggle{0%,100%{rotate:var(--mr,0deg)}50%{rotate:calc(var(--mr,0deg) * -1)}}
  .mess-wiggle{animation:mess-wiggle 3.2s ease-in-out infinite}
  @media (prefers-reduced-motion:reduce){.mess-wiggle{animation:none}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // ---------- random tilts (rotate composes with existing transforms, so nothing breaks) ----------
  const tilt = (sel, a, b) => document.querySelectorAll(sel).forEach(el => {
    el.classList.add('mess-tilt'); el.style.setProperty('--mr', R(a, b).toFixed(2) + 'deg');
  });
  tilt('.sticker, .taglist .sticker, .poster .sticker', -7, 7);
  tilt('.rules li', -2.2, 2.2);
  tilt('.btn', -2.5, 2.5);
  tilt('.counter, .havecode, .bigscore', -3, 3);
  tilt('.card', -3, 3);
  tilt('.cnav a.b', -4, 4);
  tilt('.eyebrow', -3, 1);

  // ---------- hand-drawn edges ----------
  const hand = () => `${R(10,22)|0}px ${R(4,14)|0}px ${R(12,24)|0}px ${R(5,12)|0}px / ${R(5,12)|0}px ${R(14,24)|0}px ${R(4,12)|0}px ${R(12,22)|0}px`;
  document.querySelectorAll('.btn, .rules li, .card, .codebox, input, .havecode').forEach(el => {
    el.classList.add('mess-hand'); el.style.setProperty('--mh', hand());
  });

  // ---------- rules list: random sticker colors (never two the same in a row) ----------
  let prev = '';
  document.querySelectorAll('.rules li').forEach(li => {
    let c; do { c = pick(['', 'm-y', 'm-l', 'm-w']); } while (c === prev); prev = c;
    if (c) li.classList.add(c);
  });

  // ---------- wobbly logo letters ----------
  document.querySelectorAll('.logo, .cnav-logo').forEach(logo => {
    logo.setAttribute('aria-label', logo.textContent.trim());
    logo.classList.add('mess-logo');
    const walk = node => [...node.childNodes].forEach(n => {
      if (n.nodeType === 3){
        const frag = document.createDocumentFragment();
        [...n.textContent].forEach(ch => {
          const s = document.createElement('span'); s.className = 'ml'; s.textContent = ch; s.setAttribute('aria-hidden', 'true');
          s.style.setProperty('--my', R(-0.06, 0.06).toFixed(3) + 'em'); s.style.setProperty('--mr', R(-6, 6).toFixed(1) + 'deg');
          frag.appendChild(s);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && !n.classList.contains('s')) walk(n);
    });
    walk(logo);
  });

  // ---------- marker scribble under a few words ----------
  document.querySelectorAll('.lead b, .manifesto h3').forEach((el, i) => { if (i < 2) el.classList.add('mess-scribble'); });

  // ---------- wiggle a couple of random stickers ----------
  [...document.querySelectorAll('.taglist .sticker, .poster .sticker')].sort(() => Math.random() - .5).slice(0, 2)
    .forEach(el => el.classList.add('mess-wiggle'));

  // ---------- scattered doodles in the margins ----------
  const svg = (inner, w, h) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
  const DOODLES = [
    () => svg(`<path d="M20 2 L25 15 L38 15 L28 23 L32 37 L20 29 L8 37 L12 23 L2 15 L15 15 Z" fill="${pick([Y, L, W])}" stroke="${K}" stroke-width="3"/>`, 40, 40),
    () => svg(`<path d="M4 30 C14 4 30 38 40 12 S58 26 66 6" stroke="${pick([Y, L])}" stroke-width="4"/>`, 70, 40),
    () => svg(`<path d="M6 6 L30 30 M30 6 L6 30" stroke="${pick([Y, K, L])}" stroke-width="6"/>`, 36, 36),
    () => svg(`<path d="M5 40 C25 38 40 30 52 10 M40 12 L53 9 L52 23" stroke="${pick([Y, W])}" stroke-width="4"/>`, 60, 46),
    () => svg(`<circle cx="22" cy="22" r="17" stroke="${pick([Y, L])}" stroke-width="4" stroke-dasharray="7 6"/>`, 44, 44),
    () => svg(`<path d="M4 8 C12 2 18 14 26 8 S40 2 46 8 M4 20 C12 14 18 26 26 20 S40 14 46 20" stroke="${pick([L, Y])}" stroke-width="3.5"/>`, 50, 28),
    () => svg(`<circle cx="10" cy="10" r="7" fill="${Y}"/><circle cx="26" cy="18" r="4" fill="${L}"/><circle cx="16" cy="28" r="3" fill="${W}"/>`, 34, 34),
    () => `<span class="mess-word" style="background:${pick([Y, L, W])};color:${K}">${pick(['OOPS', 'LOL', 'NOPE', 'NO MEETINGS', 'OUT OF OFFICE', 'BRB', '!!!', 'WHOOPS', 'CTRL+Z'])}</span>`,
    () => `<span class="mess-tape"></span>`,
  ];
  function scatter(){
    const old = document.querySelector('.mess-doodles'); if (old) old.remove();
    const box = document.createElement('div'); box.className = 'mess-doodles'; box.setAttribute('aria-hidden', 'true');
    const H = Math.max(document.documentElement.scrollHeight, innerHeight), Wd = document.documentElement.clientWidth;
    const col = Math.min(520, Wd);                     // content column width
    const side = (Wd - col) / 2;                        // empty margin on each side (desktop)
    document.body.style.position = document.body.style.position || 'relative';
    box.style.height = H + 'px'; document.body.appendChild(box);   // attach first so sizes can be measured
    const n = Math.round(H / 170);
    for (let i = 0; i < n; i++){
      const d = document.createElement('div'); d.innerHTML = pick(DOODLES)();
      const left = i % 2 === 0;
      d.style.top = R(70, H - 60) + 'px'; d.style.rotate = R(-35, 35) + 'deg';
      box.appendChild(d);
      if (side > 90){
        // desktop: anywhere in the empty side margins
        d.style.left = (left ? R(10, side - 90) : Wd - side + R(10, side - 90)) + 'px';
      } else {
        // phones: only peek in from the screen edge, never over the text
        const ow = d.offsetWidth, extra = (d.getBoundingClientRect().width - ow) / 2, peek = R(9, 16);   // extra = rotation overhang
        d.style.left = (left ? peek - ow - extra : Wd - peek + extra) + 'px';
      }
    }
  }
  // wait for the brand fonts so the word stickers are measured at their real size
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(scatter);
  // only on real width changes (phones fire resize when the address bar hides while scrolling)
  let t, lastW = innerWidth;
  addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(t); t = setTimeout(scatter, 250); });
  // screens change height on the game page → re-scatter only when the visible screen changes
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(scatter, 50); });
  document.querySelectorAll('.screen').forEach(s => mo.observe(s, { attributes: true, attributeFilter: ['class'] }));
})();
