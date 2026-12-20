// ===== cap'S,hit — top bar for the staff tools (staff, dashboard, inventory when it is on) =====
// Usage: <script src="staff-nav.js" defer></script>
(() => {
  const here = (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
  const links = [['./', '🏠', 'Home', 'Home', ''], ['staff.html', '🧾', 'Stand', 'Stand', 'staff'],
                 ['dashboard.html', '📊', 'Dashboard', 'Dash', 'dashboard'], ['inventory.html', '📦', 'Inventory', 'Stock', 'inventory']];
  // the old /inventory page is off while sales go through HQ (config.js → INVENTORY_PAGE)
  if ((window.CAPSHIT_CONFIG || {}).INVENTORY_PAGE === false) links.splice(links.findIndex((l) => l[4] === 'inventory'), 1);
  // HQ button: shows only once HQ_URL is set in config.js
  const hq = ((window.CAPSHIT_CONFIG || {}).HQ_URL || '').trim();
  if (/^https:\/\//.test(hq)) links.push([hq, '🚀', 'Open HQ', 'HQ', 'hq']);
  const st = document.createElement('style');
  st.textContent = `
  .snav{position:sticky;top:0;z-index:15;background:#070707;border-bottom:2px solid #222;padding:calc(8px + env(safe-area-inset-top)) 12px 8px;margin-bottom:14px}
  .snav-in{max-width:960px;margin:0 auto;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}
  .snav-in::-webkit-scrollbar{display:none}
  .snav a{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;text-decoration:none;color:#fff;background:#151515;
    border:2px solid #2a2a2a;border-radius:999px;padding:7px 12px;font:800 13px/1 'Inter',system-ui,sans-serif;white-space:nowrap}
  .snav a.on{background:#FCFC62;color:#070707;border-color:#070707}
  .snav a.home{background:#23427D;border-color:#23427D}
  .snav a.hq{margin-left:auto;background:#A6CFD5;color:#070707;border-color:#070707}
  @media (max-width:430px){.snav.has-hq a.home .s{display:none}.snav.has-hq .snav-in{gap:4px}.snav.has-hq a{padding:7px 8px}}
  @media (max-width:370px){.snav.has-hq a{padding:7px 6px;font-size:11.5px}}
  .snav a .s{display:none}
  @media (max-width:430px){.snav a .t{display:none}.snav a .s{display:inline}.snav a{padding:7px 10px;gap:4px}}
  @media (max-width:370px){.snav{padding-left:8px;padding-right:8px}.snav-in{gap:4px}.snav a{padding:7px 7px;font-size:12px;gap:3px}}`;
  document.head.appendChild(st);
  const nav = document.createElement('nav'); nav.className = 'snav' + (links.length > 4 ? ' has-hq' : ''); nav.setAttribute('aria-label', 'Staff');
  nav.innerHTML = '<div class="snav-in">' + links.map(([href, ico, label, short, key]) =>
    `<a href="${href}" class="${key === here ? 'on' : ''}${key === '' ? ' home' : key === 'hq' ? ' hq' : ''}"${key === here ? ' aria-current="page"' : ''} aria-label="${label}">${ico}<span class="t">${label}</span><span class="s">${short}</span></a>`).join('') + '</div>';
  document.body.prepend(nav);
})();
