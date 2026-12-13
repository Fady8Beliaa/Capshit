// ===== cap'S,hit — smart navbar (shared by index.html and shop.html) =====
// Usage: <script src="nav.js" defer></script>  (after config.js)
// - Home / Shop / Instagram buttons, current page highlighted
// - hides while scrolling down, comes back when scrolling up
// - hidden while <body> has class "focus" (the game and the win form set it)
(() => {
  const C = window.CAPSHIT_CONFIG || {};
  const IG = C.IG_URL || 'https://www.instagram.com/cap.s.hit/';
  const onShop = /\/shop(\.html)?\/?$/.test(location.pathname);

  const css = `
  .cnav{position:fixed;top:0;left:0;right:0;z-index:50;background:#070707;border-bottom:3px solid #FCFC62;
    padding:calc(8px + env(safe-area-inset-top)) 12px 8px;transition:transform .25s ease}
  .cnav.hide{transform:translateY(-110%)}
  body.focus .cnav{display:none}
  body.focus .cnav-space{display:none}
  .cnav-in{max-width:520px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:8px}
  .cnav-logo{font-family:'Archivo Black','Arial Black',sans-serif;color:#FCFC62;font-size:20px;text-decoration:none;
    transform:rotate(-4deg);white-space:nowrap;letter-spacing:-.01em}
  .cnav-logo span{display:inline-block;text-shadow:2px 0 0 #A6CFD5,-2px 0 0 #000}
  .cnav-links{display:flex;gap:6px}
  .cnav a.b{display:inline-flex;align-items:center;gap:5px;text-decoration:none;color:#fff;background:#151515;
    border:2px solid #2a2a2a;border-radius:999px;padding:7px 11px;font:800 13px/1 'Inter',system-ui,sans-serif;
    white-space:nowrap;position:relative;transition:transform .08s}
  .cnav a.b:active{transform:translateY(2px)}
  .cnav a.b.on{background:#FCFC62;color:#070707;border-color:#070707;box-shadow:3px 3px 0 #A6CFD5}
  .cnav .soon{position:absolute;top:-9px;right:-6px;background:#A6CFD5;color:#070707;font:800 8px/1 'Inter',sans-serif;
    letter-spacing:.08em;padding:3px 5px;border-radius:99px;border:2px solid #070707;transform:rotate(8deg)}
  .cnav-space{height:calc(58px + env(safe-area-inset-top))}
  @media (max-width:370px){.cnav a.b .t{display:none}.cnav a.b{padding:8px 11px;font-size:16px}}
  @media (prefers-reduced-motion:reduce){.cnav{transition:none}}`;

  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const nav = document.createElement('nav');
  nav.className = 'cnav'; nav.setAttribute('aria-label', 'Main');
  nav.innerHTML = `<div class="cnav-in">
    <a class="cnav-logo" href="./" aria-label="cap'S,hit home">cap'<span>S</span>,hit</a>
    <div class="cnav-links">
      <a class="b${onShop ? '' : ' on'}" href="./"${onShop ? '' : ' aria-current="page"'}>🏠<span class="t">Home</span></a>
      <a class="b${onShop ? ' on' : ''}" href="shop.html"${onShop ? ' aria-current="page"' : ''}>🧢<span class="t">Shop</span><i class="soon">SOON</i></a>
      <a class="b" href="${IG}" target="_blank" rel="noopener">📸<span class="t">Insta</span></a>
    </div></div>`;
  const space = document.createElement('div'); space.className = 'cnav-space';
  document.body.prepend(space); document.body.prepend(nav);

  // Home on the game page: go back to the landing screen without a reload if we're already here
  if (!onShop) nav.querySelectorAll('a[href="./"]').forEach(a => a.addEventListener('click', e => {
    const land = document.getElementById('landing');
    if (land && !land.classList.contains('on') && window.capshitShow){ e.preventDefault(); window.capshitShow('landing'); }
    else if (land && land.classList.contains('on')){ e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }));

  // Smart hide: down = hide, up = show, always shown near the top
  let lastY = window.scrollY, ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY, d = y - lastY;
      if (y < 60 || d < -6) nav.classList.remove('hide');
      else if (d > 6) nav.classList.add('hide');
      lastY = y; ticking = false;
    });
  }, { passive: true });
})();
