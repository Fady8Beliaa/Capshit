// cap'S,hit: shared script for the home, shop and about pages (cart, catalog, cap pages, tree, snow)
(() => {
'use strict';
const C = Object.assign({ IG_URL:'https://www.instagram.com/cap.s.hit/', IG_HANDLE:'@cap.s.hit', CLEAN_MODE:false }, window.CAPSHIT_CONFIG || {});
const DEMO = !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const store = { get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d }catch(e){ return d } },
                set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} } };
const egp = n => Number(n).toLocaleString('en-US') + ' EGP';
// "Blue Banana" -> "blue-banana": the cap's page lives at /cap/blue-banana
const slugify = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cap';
const capHref = it => 'cap/' + slugify(it.name);
// Photos for a cap: the list in config.js (PHOTOS), else the photo saved in HQ, else none (the drawn cap is used)
function photosOf(it){ if (!it || it.status === 'coming_soon') return [];
  const listed = (C.PHOTOS || {})[slugify(it.name)];
  if (Array.isArray(listed) && listed.length) return listed.filter(Boolean);
  return it.photo_url ? [it.photo_url] : [] }
function capPic(it, opts, sizes){ const ph = photosOf(it)[0];
  return ph ? `<img class="photo" src="${esc(ph)}" width="1024" height="1024"${srcsetAttr(ph, sizes || '50vw')} alt="" loading="lazy">` : capSVG(it.color, opts) }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// phones get their own layout and behaviour; desktop keeps the original
const PHONE = matchMedia('(max-width: 767px)');
// code prefixes stay in caps (HIT-, PO-) even inside lowercase text
const codeify = h => h.replace(/\b(HIT|PO|DL|RT)-/gi, m => `<span class="code">${m.toUpperCase()}</span>`);
// phone-sized copies of the cap photos live in assets/caps/480|768|200/
const sizedSrc = (src, w) => /^assets\/caps\/[^/]+\.webp$/.test(src) ? src.replace('assets/caps/', `assets/caps/${w}/`) : null;
const srcsetAttr = (src, sizes) => { const a = sizedSrc(src, 480);
  return a && PHONE.matches ? ` srcset="${esc(a)} 480w, ${esc(sizedSrc(src, 768))} 768w, ${esc(src)} 1024w" sizes="${sizes}" data-full="${esc(src)}"` : '' };
// a missing small copy falls back to the original photo
document.addEventListener('error', e => { const i = e.target;
  if (i && i.tagName === 'IMG' && i.dataset.full && !i.dataset.fellBack){ i.dataset.fellBack = '1'; i.removeAttribute('srcset'); i.src = i.dataset.full } }, true);
function toast(t, withCart){ const el = $('#toast'), top = PHONE.matches;
  el.innerHTML = esc(t) + (top && withCart ? '<button type="button" class="toast-act" data-open-cart>View cart</button>' : '');
  el.classList.toggle('top', top); el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), top ? 2500 : 2200) }

/* ---------------- API (Supabase RPC, or demo) ---------------- */
async function rpc(fn, body = {}){
  if (DEMO) return demo(fn, body);
  const headers = { 'Content-Type':'application/json', apikey:C.SUPABASE_ANON_KEY };
  if (!C.SUPABASE_ANON_KEY.startsWith('sb_')) headers.Authorization = 'Bearer ' + C.SUPABASE_ANON_KEY;
  const r = await fetch(C.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, { method:'POST', headers, body:JSON.stringify(body) });
  if (!r.ok) throw new Error('rpc ' + r.status);
  return r.json();
}
const DEMO_ITEMS = [
  {id:1,name:'Blue Banana',color:'#2F5FB3',price:400,compare_at_price:800,status:'live'},
  {id:2,name:'Marlboro Olive',color:'#6B7A3A',price:400,compare_at_price:800,status:'live'},
  {id:3,name:'Pink Cola',color:'#F49AC1',price:400,compare_at_price:800,status:'live'},
  {id:4,name:'Grey',color:'#8A8D91',price:400,compare_at_price:800,status:'live'},
  {id:5,name:'Purple',color:'#7B4BB7',price:400,compare_at_price:800,status:'live'},
  {id:7,name:'Xmas Edition',color:'#B23A3A',price:null,status:'coming_soon',description:'Limited Xmas drop. Reserve yours, price confirmed at launch.'}];
function demo(fn, b){
  return new Promise(res => setTimeout(() => {
    if (fn === 'shop_catalog') res({status:'ok', preorders_open:true, promo_pct:15, xmas_drop_date:'2026-12-24', items:DEMO_ITEMS});
    else if (fn === 'shop_check_promo') res({status: /^(HIT-)?[A-Z0-9]{5}$/.test((b.p_code||'').toUpperCase()) ? 'valid' : 'not_found', promo_pct:15});
    else if (fn === 'preorder_submit') res({status:'ok', ref:'PO-DEMO' + Math.floor(Math.random()*9), total:0});
    else if (fn === 'preorder_track') res({status:'ok', ref:b.p_ref, state:'new'});
    else if (fn === 'shop_delivery_options') res({status:'ok', enabled:true, fee_mode:'flat', flat_fee:80, free_over_qty:0, zones:[
      {id:1,governorate:'Cairo',name:'Nasr City',fee:80,eta:'1–2 days'},{id:4,governorate:'Cairo',name:'Maadi',fee:80,eta:'1–2 days'},
      {id:8,governorate:'Cairo',name:'Other Cairo',fee:80,eta:'2–3 days'},{id:11,governorate:'Giza',name:'Haram / Faisal',fee:80,eta:'2–3 days'},
      {id:14,governorate:'Giza',name:'Other Giza',fee:80,eta:'2–3 days'}]});
    else if (fn === 'preorder_submit_v2') res({status:'ok', ref:'PO-DEMO' + Math.floor(Math.random()*9), total:400, delivery_fee:b.p_fulfillment === 'delivery' ? 80 : undefined, grand_total:b.p_fulfillment === 'delivery' ? 480 : 400});
    else if (fn === 'preorder_track_v2') res({status:'ok', ref:(b.p_ref || '').toUpperCase(), state:'fulfilled', fulfillment:'delivery', items:[{item_id:1,name:'Blue Banana',qty:1,unit_price:400}],
      delivery:{status:'delivered', zone:'Maadi', fee:80, attempts:2, timeline:[{status:'confirmed',at:'2026-12-20T10:00:00Z'},{status:'processing',at:'2026-12-20T15:00:00Z'},
        {status:'out_for_delivery',at:'2026-12-21T11:00:00Z'},{status:'failed',at:'2026-12-21T13:00:00Z'},{status:'out_for_delivery',at:'2026-12-22T11:00:00Z'},{status:'delivered',at:'2026-12-22T12:30:00Z'}]}});
    else if (fn === 'return_request_submit') res({status:'ok', ref:'RT-DEMO1'});
    else res({status:'error'});
  }, 350));
}

/* ---------------- cap illustration ---------------- */
function shade(hex, amt){ const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(v + amt))); return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('') }
function capSVG(color, opts = {}){
  const dark = shade(color, -38), light = shade(color, 34), logo = opts.logo !== false;
  return `<svg viewBox="0 0 220 150" aria-hidden="true">
    <path d="M24 104 C22 52 62 18 112 18 C158 18 186 52 186 104 Z" fill="${color}" stroke="#070707" stroke-width="5" stroke-linejoin="round"/>
    <path d="M112 18 C92 40 84 70 86 104" fill="none" stroke="${dark}" stroke-width="4"/>
    <path d="M112 18 C140 38 152 70 150 104" fill="none" stroke="${dark}" stroke-width="4"/>
    <path d="M38 62 C52 40 74 30 96 28" fill="none" stroke="${light}" stroke-width="7" stroke-linecap="round" opacity=".7"/>
    <path d="M20 104 L190 104 C206 104 214 112 214 118 C214 128 196 132 176 128 L20 118 Z" fill="${dark}" stroke="#070707" stroke-width="5" stroke-linejoin="round"/>
    <circle cx="112" cy="18" r="7" fill="${dark}" stroke="#070707" stroke-width="4"/>
    <circle cx="66" cy="62" r="3" fill="#070707" opacity=".55"/><circle cx="160" cy="62" r="3" fill="#070707" opacity=".55"/>
    ${logo ? `<g transform="translate(118 66) rotate(-6)"><rect x="-26" y="-17" width="52" height="34" rx="8" fill="#FCFC62" stroke="#070707" stroke-width="4"/>
      <text x="0" y="9" text-anchor="middle" font-family="Archivo Black, Arial Black, sans-serif" font-size="22" fill="#23427D">'S,</text></g>` : ''}
  </svg>`;
}

/* ---------------- strip ---------------- */
const STRIP = C.STRIP || ['pre-orders are open', '50% off: 800 → 400 EGP', 'xmas edition dropping soon', "Head's up. Standards down.", 'decorate our tree, post it, tag us',
  'wear your bad influence', 'Got a HIT- code? Use it at checkout', C.CLEAN_MODE ? 'sorry, we don\'t do serious' : 'Zero f*cks given. Full caps worn.'];
const setText = (sel, v) => { const el = $(sel); if (el) el.textContent = v };
// tapes: four copies so the loop never runs short on wide screens (the animation moves by half)
const tapeHTML = list => [...list, ...list, ...list, ...list].map(t => `<span>${codeify(esc(t))}</span>`).join('');
if ($('#stripTrack')) $('#stripTrack').innerHTML = tapeHTML(STRIP);
if ($('#stripTrackB')) $('#stripTrackB').innerHTML = tapeHTML([...STRIP].reverse());
$$('#igLink, #igFoot, #aboutIg, .ig-link').forEach(a => a.href = C.IG_URL); setText('#igHandle', C.IG_HANDLE); setText('#igFootHandle', C.IG_HANDLE);
if (C.CLEAN_MODE) $$('#taglines [data-loud]').forEach(el => el.remove());
// WhatsApp shows only when config.js says SHOW_WHATSAPP: true
if (C.SHOW_WHATSAPP) document.documentElement.classList.add('show-wa');
// footer contact links follow config.js
if (C.WHATSAPP){ const d = String(C.WHATSAPP).replace(/\D/g, ''), intl = d.startsWith('0') ? '2' + d : d;
  $$('.wa-link').forEach(a => a.href = 'https://wa.me/' + intl); $$('.wa-num').forEach(s => s.textContent = C.WHATSAPP) }
if (C.BUSINESS_EMAIL) $$('.mail-link').forEach(a => { a.href = 'mailto:' + C.BUSINESS_EMAIL; a.textContent = C.BUSINESS_EMAIL });
// policy pages: legal name, email and WhatsApp come from config.js
$$('[data-fill]').forEach(el => { const v = String(C[el.dataset.fill] || '').trim(); if (!v){ el.classList.add('fill-missing'); return }
  if (el.dataset.fill === 'BUSINESS_EMAIL') el.innerHTML = `<a href="mailto:${esc(v)}">${esc(v)}</a>`;
  else if (el.dataset.fill === 'WHATSAPP'){ const d = v.replace(/\D/g, ''), intl = d.startsWith('0') ? '2' + d : d; el.innerHTML = `<a href="https://wa.me/${intl}" target="_blank" rel="noopener">${esc(v)}</a>` }
  else el.textContent = v });
$('#footYear').textContent = new Date().getFullYear();
if ($('#heroCapA')){ $('#heroCapA').innerHTML = capSVG('#2F5FB3'); $('#heroCapB').innerHTML = capSVG('#F49AC1') }
if ($('#peekCap')) $('#peekCap').innerHTML = capSVG('#FCFC62', {logo:false});
// menu: a dropdown on tablets, a full-screen sheet on phones. ×, Esc, a link or the back gesture close it.
let menuState = false, menuViaBack = false;
function setMenu(open, keepHistory){
  const links = $('#links'), btn = $('#menuBtn'); if (!links || open === menuState) return;
  menuState = open; links.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('menu-open', open && PHONE.matches);
  if (!PHONE.matches) return;
  if (open){ history.pushState({ menu:true }, ''); setTimeout(() => { const f = $('#menuClose'); f && f.focus({ preventScroll:true }) }, 60) }
  else if (!keepHistory && history.state && history.state.menu){ menuViaBack = true; history.back() }
  if (!open) btn.focus({ preventScroll:true });
}
$('#menuBtn').onclick = () => setMenu(!menuState);
if ($('#menuClose')) $('#menuClose').onclick = () => setMenu(false);
$$('#links a').forEach(a => a.addEventListener('click', () => setMenu(false, true)));
addEventListener('popstate', () => { if (menuState){ menuViaBack = true; setMenu(false, true) } });
PHONE.addEventListener('change', () => setMenu(false, true));

/* ---------------- catalog ---------------- */
let CAT = { items:[], preorders_open:true, promo_pct:0 };
const itemById = id => CAT.items.find(i => i.id === id);
function cardHTML(it, best){
  return it.status === 'coming_soon' ? `
    <article class="card soon">
      <a class="pic open" href="${capHref(it)}" aria-label="${esc(it.name)}: see details">${capSVG(it.color, {logo:false})}<span class="q">?</span><span class="ribbon">coming soon</span><span class="view">peek →</span></a>
      <div class="body"><h3><a class="open" href="${capHref(it)}">${esc(it.name)}</a></h3><p class="desc">${esc(it.description || 'Dropping soon.')}</p>
        <div class="row"><span class="price">TBA</span><button class="btn small" data-add="${it.id}">Reserve 🎁</button></div></div>
    </article>` : `
    <article class="card">
      <a class="pic open" href="${capHref(it)}" aria-label="${esc(it.name)}: see photos" style="background:${shade(it.color, 120)}">${capPic(it, undefined, '46vw')}${best ? '<span class="ribbon">best seller</span>' : ''}${it.compare_at_price ? `<span class="sale">−${Math.round(100 - it.price / it.compare_at_price * 100)}%</span>` : ''}<span class="view">see it →</span></a>
      <div class="body"><h3><a class="open" href="${capHref(it)}">${esc(it.name)}</a></h3>
        <div class="row"><span class="price">${it.compare_at_price ? `<s class="was">${it.compare_at_price}</s> ` : ''}${it.price} <small>EGP</small></span><button class="btn small" data-add="${it.id}">Add +</button></div></div>
    </article>`;
}
async function loadCatalog(){
  try{ CAT = await rpc('shop_catalog'); }catch(e){ CAT = { items:DEMO_ITEMS, preorders_open:true, promo_pct:0, offline:true } }
  if (!CAT.preorders_open && $('#statusPill')){ $('#statusPill').innerHTML = '<i class="dot" style="background:#ff8a8a"></i> pre-orders closed for now'; }
  const g = $('#grid');
  if (g) g.innerHTML = CAT.items.map(it => cardHTML(it)).join('');
  // home page: the best sellers from config.js (falls back to the first two caps on sale if one is renamed)
  const bg = $('#bestGrid');
  if (bg){ const live = CAT.items.filter(i => i.status !== 'coming_soon');
    let picks = (C.BEST_SELLERS || []).map(sl => live.find(i => slugify(i.name) === sl)).filter(Boolean);
    if (picks.length < 2) picks = [...picks, ...live.filter(i => !picks.includes(i))].slice(0, 2);
    bg.innerHTML = picks.map(it => cardHTML(it, true)).join('') }
  const xm = CAT.items.find(i => i.status === 'coming_soon');
  if ($('#reserveXmas')){ $('#reserveXmas').hidden = !xm; if (xm) $('#reserveXmas').onclick = () => add(xm.id) }
  if (CAT.xmas_drop_date && $('#countdown')) startCountdown(CAT.xmas_drop_date);
  renderCart();
  if ($('#capView') && capSlug()) renderCap(capSlug());
  // a cap renamed or removed in HQ: its spot on the group photo stops linking
  $$('#gangHot a').forEach(a => { a.hidden = !CAT.items.some(i => capHref(i) === a.getAttribute('href')) });
}
document.addEventListener('click', e => { const b = e.target.closest('[data-add]'); if (b) add(+b.dataset.add) });

function startCountdown(dateStr){
  const end = new Date(dateStr + 'T00:00:00+02:00').getTime(); const el = $('#countdown');
  const tick = () => { const s = Math.max(0, Math.floor((end - Date.now()) / 1000));
    if (!s){ el.hidden = true; $('#soonLine').textContent = 'it\'s here'; return }
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    el.innerHTML = [[d,'days'],[h,'hrs'],[m,'min'],[x,'sec']].map(([v,l]) => `<div><b>${String(v).padStart(2,'0')}</b><span>${l}</span></div>`).join('');
    el.hidden = false; $('#soonLine').hidden = true; };
  tick(); setInterval(tick, 1000);
}

/* ---------------- cart ---------------- */
let cart = store.get('capshit_cart', []);      // [{id, qty}]
let promo = store.get('capshit_promo', null);  // {code, pct}
let step = 'cart';
const MAX_QTY = 20;
function saveCart(){ store.set('capshit_cart', cart); store.set('capshit_promo', promo) }
function cartQty(){ return cart.reduce((a, l) => a + l.qty, 0) }
function add(id){
  if (!CAT.preorders_open){ toast('pre-orders are closed right now'); return }
  if (cartQty() >= MAX_QTY){ toast('max ' + MAX_QTY + ' caps per pre-order'); return }
  const l = cart.find(x => x.id === id); l ? l.qty++ : cart.push({ id, qty:1 });
  saveCart(); renderCart(); const b = $('#cartBtn'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
  const bd = $('#cartCount'); bd.classList.remove('pop'); void bd.offsetWidth; bd.classList.add('pop');
  toast('Added: ' + (itemById(id)?.name || 'cap') + ' 🧢', true);
}
function totals(){
  let sub = 0, tba = false, was = 0;
  cart.forEach(l => { const it = itemById(l.id); if (!it) return; if (it.price == null) tba = true; else { sub += it.price * l.qty; was += (it.compare_at_price || it.price) * l.qty } });
  const pct = promo?.pct || 0, disc = Math.round(sub * pct / 100);
  return { sub, disc, total: sub - disc, tba, saved: was - sub + disc };
}
function renderCart(){
  cart = cart.filter(l => itemById(l.id) || !CAT.items.length);
  const n = cartQty(), badge = $('#cartCount'); badge.textContent = n; badge.classList.toggle('on', n > 0);
  if (step !== 'cart') return;
  $('#drawerTitle').textContent = 'your cart';
  const body = $('#drawerBody'), foot = $('#drawerFoot');
  if (!n){
    body.innerHTML = `<div class="empty"><div class="h">Empty. Suspicious.</div><p class="muted">Your head deserves better.</p><br><a class="btn small" href="shop" data-close>See the lineup</a></div>`;
    foot.innerHTML = ''; return;
  }
  body.innerHTML = cart.map(l => { const it = itemById(l.id) || { name:'Cap', color:'#23427D' };
    return `<div class="line"><div class="thumb" style="background:${it.status === 'coming_soon' ? '#070707' : shade(it.color, 120)}">${capPic(it, {logo: it.status !== 'coming_soon'})}</div>
      <div><h4>${esc(it.name)}</h4><div class="sub">${it.price == null ? 'reserve · price TBA' : (it.compare_at_price ? `<s>${it.compare_at_price}</s> ` : '') + egp(it.price) + ' each'}</div><button class="rm" data-rm="${l.id}">Remove</button></div>
      <div class="qty"><button data-dec="${l.id}" aria-label="less">−</button><span>${l.qty}</span><button data-inc="${l.id}" aria-label="more">+</button></div></div>` }).join('') + `
    <div style="margin-top:18px">
      <label class="field" style="margin-bottom:4px"><span>promo code (from the game)</span>
        <div class="promo-row"><input id="promoIn" placeholder="HIT-XXXXX" value="${esc(promo?.code || '')}" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="btn small blue" id="promoBtn">${promo ? 'Remove' : 'Apply'}</button></div></label>
      <p class="msg ${promo ? 'ok' : ''}" id="promoMsg">${promo ? (promo.pct ? `✓ ${promo.code}: ${promo.pct}% off` : `✓ ${promo.code} saved: your discount is confirmed when we call`) : ''}</p>
    </div>`;
  const t = totals();
  foot.innerHTML = `
    <div class="sum"><span>subtotal</span><span>${egp(t.sub)}</span></div>
    ${t.disc ? `<div class="sum" style="color:#1f7a3b"><span>promo</span><span>−${egp(t.disc)}</span></div>` : ''}
    ${t.tba ? `<div class="sum"><span>xmas edition</span><span>price TBA</span></div>` : ''}
    <div class="sum total"><span>total</span><span>${egp(t.total)}${t.tba ? ' +' : ''}</span></div>
    ${t.saved > 0 ? `<p class="saved">you're saving ${egp(t.saved)} 🔥</p>` : ''}
    <p class="muted" style="margin:8px 0 14px">Nothing to pay now. We confirm by phone, then you pay on pickup or delivery.</p>
    <button class="btn" id="toCheckout" style="width:100%;justify-content:center">Checkout →</button>`;
}
$('#drawerBody').addEventListener('click', async e => {
  const t = e.target;
  if (t.dataset.inc){ if (cartQty() >= MAX_QTY) return toast('max ' + MAX_QTY + ' caps'); cart.find(l => l.id == t.dataset.inc).qty++; }
  else if (t.dataset.dec){ const l = cart.find(l => l.id == t.dataset.dec); l.qty--; if (!l.qty) cart = cart.filter(x => x !== l); }
  else if (t.dataset.rm){ cart = cart.filter(l => l.id != t.dataset.rm); }
  else if (t.id === 'promoBtn'){
    if (promo){ promo = null; saveCart(); renderCart(); return }
    const code = $('#promoIn').value.trim(); if (!code) return;
    t.disabled = true; const m = $('#promoMsg');
    try{ const r = await rpc('shop_check_promo', { p_code:code });
      const msgs = { not_found:"that code doesn't exist. typo?", used:'that code was already used at the stand', reserved:'that code is already on another pre-order' };
      if (r.status === 'valid'){ promo = { code:(r.code || code).toUpperCase(), pct:r.promo_pct || 0 }; saveCart(); renderCart(); toast('code applied ✓'); return }
      m.className = 'msg err'; m.textContent = msgs[r.status] || 'could not check the code';
    }catch(err){ m.className = 'msg err'; m.textContent = 'connection problem, try again' }
    t.disabled = false; return;
  } else return;
  saveCart(); renderCart();
});
$('#drawerFoot').addEventListener('click', e => { if (e.target.id === 'toCheckout'){ step = 'form'; renderForm() } });

// delivery areas we serve (Cairo and Giza); "other" lets people type theirs
const AREAS = {
  cairo: ['Abbassia', 'Ain Shams', 'Downtown', 'El Marg', 'El Obour', 'El Rehab', 'El Salam', 'El Shorouk', 'Garden City', 'Hadayek El Kobba', 'Heliopolis',
          'Helwan', 'Katameya', 'Maadi', 'Madinaty', 'Manial', 'Mokattam', 'Mostakbal City', 'Nasr City', 'New Cairo (5th Settlement)', 'Nozha',
          'Sayeda Zeinab', 'Sheraton', 'Shubra', 'Zahraa El Maadi', 'Zamalek'],
  giza: ['6th of October', 'Agouza', 'Ard El Lewa', 'Boulaq El Dakrour', 'Dokki', 'Faisal', 'Giza Square', 'Hadayek El Ahram', 'Hadayek October',
         'Haram', 'Imbaba', 'Kit Kat', 'Mohandessin', 'Omraneya', 'Sheikh Zayed', 'Warraq'] };
const CITY_NAME = { cairo:'Cairo', giza:'Giza' };
// delivery areas + fees come from HQ (shop_delivery_options). Until HQ has them, the checkout works as before.
let DLV = null;
async function deliveryOptions(){
  if (DLV !== null) return DLV;
  try{ const r = await rpc('shop_delivery_options'); DLV = r && r.status === 'ok' && Array.isArray(r.zones) ? r : false }catch(e){ DLV = false }
  return DLV }
const zoneById = id => DLV ? DLV.zones.find(z => String(z.id) === String(id)) : null;
function deliveryFee(zoneId){
  if (!DLV) return 0;
  if (DLV.fee_mode === 'free') return 0;
  if (DLV.free_over_qty > 0 && cartQty() >= DLV.free_over_qty) return 0;
  if (DLV.fee_mode === 'flat') return DLV.flat_fee || 0;
  const z = zoneById(zoneId); return z ? z.fee : (DLV.flat_fee || 0) }
const PAY_OPTS = [['cash_on_delivery', '💵 Cash on delivery'], ['instapay_on_delivery', '📲 InstaPay on delivery'],
                  ['wallet_on_delivery', '👛 Wallet on delivery'], ['prepaid_instapay', '⚡ Pay now by InstaPay']];
async function renderForm(){
  $('#drawerTitle').textContent = 'almost yours';
  $('#drawerBody').innerHTML = '<div class="loading-card" style="height:320px"></div>'; $('#drawerFoot').innerHTML = '';
  const D = await deliveryOptions(); if (step !== 'form') return;
  const V2 = !!D, canDeliver = !V2 || D.enabled;
  const saved = store.get('capshit_me', {}), addr = store.get('capshit_addr', null) || {};
  // a saved address from before HQ had areas: match its area name to an HQ area
  if (V2 && !addr.zone && addr.area){ const a = addr.area.toLowerCase(), g = CITY_NAME[addr.city];
    const z = D.zones.find(z => z.governorate === g && z.name.toLowerCase().includes(a)) || D.zones.find(z => z.governorate === g && /^other/i.test(z.name)); if (z) addr.zone = String(z.id) }
  const shipDefault = !canDeliver ? 'pickup' : saved.ship === 'pickup' ? 'pickup' : 'delivery';
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  $('#drawerTitle').textContent = 'almost yours';
  $('#drawerBody').innerHTML = `
    <form id="poForm" novalidate>
      <label class="field" id="fName"><span>name</span><input name="name" autocomplete="name" required maxlength="80" value="${esc(saved.name || '')}"></label>
      <label class="field" id="fPhone"><span>phone / whatsapp</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="01xxxxxxxxx" required value="${esc(saved.phone || '')}"></label>
      <div class="field" id="fPromo"><span>promo code (optional)</span><div id="formPromo"></div></div>
      <label class="field"><span>instagram (optional)</span><input name="ig" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="@yourhandle" maxlength="60" value="${esc(saved.ig || '')}"></label>
      <fieldset class="ship" id="fShip">
        <legend>how do you want it?</legend>
        <div class="ship-pick">
          <label${canDeliver ? '' : ' hidden'}><input type="radio" name="ship" value="delivery" ${shipDefault === 'delivery' ? 'checked' : ''}><span>🛵 Delivery</span></label>
          <label><input type="radio" name="ship" value="pickup" ${shipDefault === 'pickup' ? 'checked' : ''}><span>🤝 Pickup</span></label>
        </div>
        ${canDeliver ? '' : '<p class="muted ship-note">Delivery is paused right now. Pickup only.</p>'}
        <div class="ship-addr" id="shipAddr">
          ${addr.street ? '<p class="addr-saved">✓ using your saved address. change anything below.</p>' : ''}
          <div class="field-row">
            <label class="field" id="fCity"><span>city</span><select name="city" autocomplete="address-level1">
              ${opt('', 'Choose…', addr.city || '')}${opt('cairo', 'Cairo', addr.city)}${opt('giza', 'Giza', addr.city)}</select></label>
            <label class="field" id="fArea"><span>area</span><select name="area"></select></label>
          </div>
          <label class="field" id="fAreaOther" hidden><span>your area</span><input name="areaOther" maxlength="60" placeholder="type your area" value="${esc(addr.areaOther || '')}"></label>
          <p class="muted ship-note" id="zoneNote">We deliver in Cairo and Giza only.</p>
          <label class="field" id="fStreet"><span>street address</span><input name="street" autocomplete="address-line1" maxlength="120" placeholder="e.g. Abbas El Akkad St" value="${esc(addr.street || '')}"></label>
          <div class="field-row three">
            <label class="field" id="fBldg"><span>building no.</span><input name="bldg" maxlength="20" placeholder="e.g. 12" value="${esc(addr.bldg || '')}"></label>
            <label class="field"><span>floor no.</span><input name="floor" maxlength="20" placeholder="e.g. 3" value="${esc(addr.floor || '')}"></label>
            <label class="field"><span>apartment no.</span><input name="aptNo" maxlength="20" placeholder="e.g. 7" value="${esc(addr.aptNo || '')}"></label>
          </div>
          <label class="field"><span>extra description (optional)</span><textarea name="extra" rows="2" maxlength="160" placeholder="e.g. next to the pharmacy, blue gate">${esc(addr.extra || '')}</textarea></label>
          ${V2 ? `<label class="field" id="fMaps"><span>google maps link (optional)</span><input name="maps" type="url" inputmode="url" maxlength="500" placeholder="https://maps.app.goo.gl/…" value="${esc(addr.maps || '')}"></label>
          <label class="field"><span>best time to deliver (optional)</span><input name="slot" maxlength="60" placeholder="e.g. after 6pm, weekends" value="${esc(addr.slot || '')}"></label>
          <fieldset class="ship pay" id="fPay"><legend>how will you pay?</legend><div class="pay-pick">
            ${PAY_OPTS.map(([v, l]) => `<label><input type="radio" name="pay" value="${v}" ${(addr.pay || 'cash_on_delivery') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
          </div><p class="muted ship-note" id="payNote"></p></fieldset>` : ''}
          <label class="check"><input type="checkbox" name="saveAddr" ${addr.street || !store.get('capshit_addr_off', false) ? 'checked' : ''}><span>Save this address on this phone for next time</span></label>
        </div>
        <div class="ship-pickup" id="shipPickup">
          <p class="muted">We'll agree on the place and time when we call you.</p>
          <label class="field"><span>anything we should know? (optional)</span><textarea name="note" rows="2" maxlength="160" placeholder="e.g. call me after 6pm"></textarea></label>
        </div>
      </fieldset>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <label class="check consent" id="fConsent"><input type="checkbox" name="consent"><span><i class="consent-text">I agree to the <a href="terms" target="_blank" rel="noopener">Terms &amp; Conditions</a> and the <a href="privacy" target="_blank" rel="noopener">Privacy Policy</a>, and to my details being stored by our service providers.
        <small>We only use your details to confirm your order and tell you about drops. Returns: 14 days, or 30 days for a production defect (see the <a href="returns" target="_blank" rel="noopener">Return Policy</a>).</small></i></span></label>
      <p class="msg err" id="formMsg"></p>
    </form>`;
  $('#drawerFoot').innerHTML = `<div id="formTotal"></div>
    <div style="display:flex;gap:10px;margin-top:14px"><button class="btn small blue" id="backBtn">← Cart</button>
    <button class="btn" id="sendBtn" style="flex:1;justify-content:center">Send pre-order</button></div>`;
  const f = $('#poForm');
  const formTotal = () => { const t = totals(), n = cartQty(), caps = `${n} cap${n > 1 ? 's' : ''}${t.disc ? ` · −${egp(t.disc)}` : ''}`;
    const del = V2 && f.ship.value === 'delivery', fee = del ? deliveryFee(f.area.value) : 0;
    $('#formTotal').innerHTML = del
      ? `<div class="sum"><span>${caps}</span><span>${egp(t.total)}${t.tba ? ' +' : ''}</span></div>
         <div class="sum"><span>delivery${f.area.value ? '' : ' (pick your area)'}</span><span>${fee ? egp(fee) : 'free'}</span></div>
         <div class="sum total"><span>total</span><span>${egp(t.total + fee)}${t.tba ? ' +' : ''}</span></div>`
      : `<div class="sum total"><span>${caps}</span><span>${egp(t.total)}${t.tba ? ' +' : ''}</span></div>` };
  // promo code: the one from the cart, or add one here
  const promoUI = () => {
    $('#formPromo').innerHTML = promo
      ? `<div class="promo-on"><b class="code">${esc(promo.code)}</b><span>${promo.pct ? promo.pct + '% off ✓' : 'attached ✓'}</span><button type="button" class="rm" id="promoDrop">Remove</button></div>`
      : `<div class="promo-row"><input id="formPromoIn" placeholder="HIT-XXXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" style="text-transform:uppercase"><button type="button" class="btn small blue" id="formPromoBtn">Apply</button></div><p class="msg" id="formPromoMsg"></p>`;
    if (promo) $('#promoDrop').onclick = () => { promo = null; saveCart(); promoUI(); formTotal() };
    else $('#formPromoBtn').onclick = async () => {
      const code = $('#formPromoIn').value.trim(), m = $('#formPromoMsg'); if (!code) return;
      const b = $('#formPromoBtn'); b.disabled = true; m.className = 'msg'; m.textContent = 'checking…';
      try{ const r = await rpc('shop_check_promo', { p_code:code });
        const msgs = { not_found:"that code doesn't exist. typo?", used:'that code was already used at the stand', reserved:'that code is already on another pre-order' };
        if (r.status === 'valid'){ promo = { code:(r.code || code).toUpperCase(), pct:r.promo_pct || 0 }; saveCart(); promoUI(); formTotal(); toast('code applied ✓'); return }
        m.className = 'msg err'; m.textContent = msgs[r.status] || 'could not check the code';
      }catch(err){ m.className = 'msg err'; m.textContent = 'connection problem, try again' }
      b.disabled = false };
  };
  promoUI(); formTotal();
  // city -> its areas (HQ's areas with their fee, or the built-in list before HQ has them)
  const fillAreas = keep => { const c = f.city.value;
    if (V2){ const zs = D.zones.filter(z => z.governorate === CITY_NAME[c]);
      f.area.innerHTML = c ? opt('', 'Choose…', '') + zs.map(z => opt(String(z.id), z.name + ' · ' + (deliveryFee(z.id) ? egp(deliveryFee(z.id)) : 'free delivery'), keep)).join('') : opt('', 'Pick a city first', '') }
    else { const list = AREAS[c] || [];
      f.area.innerHTML = c ? opt('', 'Choose…', '') + list.map(a => opt(a, a, keep)).join('') + opt('other', 'other (type it)', keep) : opt('', 'Pick a city first', '') }
    f.area.disabled = !c; showOther() };
  const showOther = () => { $('#fAreaOther').hidden = V2 || f.area.value !== 'other';
    const z = V2 && zoneById(f.area.value); $('#zoneNote').textContent = z ? `${z.name}: delivery ${deliveryFee(z.id) ? egp(deliveryFee(z.id)) : 'is free'}${z.eta ? ', usually ' + z.eta : ''}.` : 'We deliver in Cairo and Giza only.';
    formTotal() };
  f.city.addEventListener('change', () => fillAreas('')); f.area.addEventListener('change', showOther);
  fillAreas(V2 ? (addr.zone || '') : (addr.area || ''));
  const payNote = () => { if (!V2) return; const p = f.pay.value;
    $('#payNote').textContent = p === 'prepaid_instapay' ? "we'll send you the instapay details when we call to confirm." : p === 'wallet_on_delivery' ? 'vodafone cash, orange cash or etisalat cash, paid when the courier arrives.' : 'paid when the courier arrives.' };
  if (V2){ $$('#poForm [name=pay]').forEach(r => r.addEventListener('change', payNote)); payNote() }
  const showShip = () => { const del = f.ship.value === 'delivery'; $('#shipAddr').hidden = !del; $('#shipPickup').hidden = del; formTotal() };
  $$('#poForm [name=ship]').forEach(r => r.addEventListener('change', showShip)); showShip();
  // the send button waits for the consent tick
  const syncSend = () => { $('#sendBtn').disabled = !f.consent.checked; $('#fConsent').classList.remove('bad') };
  f.consent.addEventListener('change', syncSend);
  f.addEventListener('input', e => { const l = e.target.closest('.field'); if (l) l.classList.remove('bad') });
  f.addEventListener('change', e => { const l = e.target.closest('.field'); if (l) l.classList.remove('bad') });
  $('#backBtn').onclick = () => { step = 'cart'; renderCart() };
  $('#sendBtn').onclick = submit; syncSend();
  f.onsubmit = e => { e.preventDefault(); submit() };
  if (PHONE.matches){   // phones: tidy the phone number and the instagram handle as people type
    f.phone.value = fmtPhone(f.phone.value);
    f.phone.addEventListener('input', () => { const end = f.phone.selectionStart === f.phone.value.length;
      f.phone.value = fmtPhone(f.phone.value); if (end) f.phone.setSelectionRange(f.phone.value.length, f.phone.value.length) });
    f.ig.addEventListener('blur', () => { f.ig.value = igHandle(f.ig.value) });
    $('#formPromo').addEventListener('input', e => { if (e.target.id === 'formPromoIn'){ const i = e.target, at = i.selectionStart; i.value = i.value.toUpperCase(); i.setSelectionRange(at, at) } });
  }
}
// "+20 10 1234 5678", "1012345678" -> "01012345678"
function normPhone(v){ let d = String(v).replace(/\D/g, ''); if (/^20\d{10}$/.test(d)) d = '0' + d.slice(2); else if (/^1\d{9}$/.test(d)) d = '0' + d; return d }
function fmtPhone(v){ const d = normPhone(v); if (!/^0/.test(d)) return String(v).replace(/[^\d+ ]/g, '');
  const x = d.slice(0, 11); return [x.slice(0, 3), x.slice(3, 7), x.slice(7)].filter(Boolean).join(' ') }
// "@name", "instagram.com/name/" -> "name"
const igHandle = v => String(v).trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^instagram\.com\//i, '').replace(/^@+/, '').replace(/[/?#].*$/, '');
async function submit(){
  const f = $('#poForm'), name = f.name.value.trim(), phone = f.phone.value.trim(), m = $('#formMsg');
  const eg = PHONE.matches, pd = normPhone(phone);
  const phoneOk = eg ? /^01[0125]\d{8}$/.test(pd) : phone.replace(/\D/g, '').length >= 10;
  $('#fName').classList.toggle('bad', name.length < 2); $('#fPhone').classList.toggle('bad', !phoneOk);
  if (name.length < 2 || !phoneOk){ m.textContent = eg && name.length >= 2 ? 'use an egyptian mobile number, like 010 1234 5678' : 'add your name and a real phone number'; return }
  if (!f.consent.checked){ $('#fConsent').classList.add('bad'); m.textContent = 'tick the box to agree to the Terms & Conditions and the Privacy Policy'; return }
  const V2 = !!DLV, ship = f.ship.value, val = k => f[k] ? f[k].value.trim().replace(/\s+/g, ' ') : '';
  const addr = { city:f.city.value, area:f.area.value, areaOther:val('areaOther'), street:val('street'), bldg:val('bldg'), floor:val('floor'), aptNo:val('aptNo'), extra:val('extra') };
  if (V2){ Object.assign(addr, { zone:f.area.value, area:(zoneById(f.area.value) || {}).name || '', maps:val('maps'), slot:val('slot'), pay:f.pay ? f.pay.value : 'cash_on_delivery' }) }
  if (ship === 'delivery'){
    const miss = { fCity:!addr.city, fArea:!addr.area, fAreaOther:!V2 && addr.area === 'other' && addr.areaOther.length < 2, fStreet:addr.street.length < 3, fBldg:!addr.bldg };
    if (V2) miss.fMaps = !!addr.maps && !/^https:\/\/\S+$/i.test(addr.maps);
    Object.entries(miss).forEach(([id, bad]) => $('#' + id).classList.toggle('bad', bad));
    if (miss.fMaps && Object.values(miss).filter(Boolean).length === 1){ m.textContent = 'the maps link should start with https:// (or leave it empty)'; return }
    if (Object.values(miss).some(Boolean)){ m.textContent = 'add your city, area, street and building number so we can deliver'; return }
  }
  // HQ shows this note on each pre-order (and in the CSV)
  const areaName = addr.area === 'other' ? addr.areaOther : addr.area;
  const where = ship === 'delivery'
    ? 'DELIVERY: ' + [CITY_NAME[addr.city] + ' · ' + areaName, addr.street, 'bldg ' + addr.bldg, addr.floor && 'floor ' + addr.floor, addr.aptNo && 'apt ' + addr.aptNo].filter(Boolean).join(', ')
      + (addr.extra ? ' · ' + addr.extra : '')
    : 'PICKUP' + (val('note') ? ' · ' + val('note') : '');
  const note = where.slice(0, 500);
  const street = [addr.street, 'bldg ' + addr.bldg, addr.floor && 'floor ' + addr.floor, addr.aptNo && 'apt ' + addr.aptNo].filter(Boolean).join(', ');
  const btn = $('#sendBtn'); btn.disabled = true; btn.textContent = 'Sending…'; m.textContent = '';
  store.set('capshit_me', { name, phone, ig:f.ig.value.trim(), ship });
  if (ship === 'delivery'){ if (f.saveAddr.checked){ store.set('capshit_addr', addr); store.set('capshit_addr_off', false) } else { localStorage.removeItem('capshit_addr'); store.set('capshit_addr_off', true) } }
  try{
    const base = { p_name:name, p_phone:eg ? pd : phone, p_instagram:eg ? igHandle(f.ig.value) : f.ig.value.trim(), p_lines:cart.map(l => ({ item_id:l.id, qty:l.qty })),
                   p_promo_code:promo?.code || null, p_hp:f.website.value };
    const r = !V2 ? await rpc('preorder_submit', { ...base, p_note:note })
      : await rpc('preorder_submit_v2', ship === 'delivery'
          ? { ...base, p_note:null, p_fulfillment:'delivery', p_zone_id:Number(addr.zone), p_address:street.slice(0, 300), p_landmark:addr.extra || null,
              p_maps_url:addr.maps || null, p_slot:addr.slot || null, p_pay:addr.pay }
          : { ...base, p_note:val('note') ? val('note').slice(0, 500) : null, p_fulfillment:'pickup' });
    const errs = { invalid:'check your details', too_many:'you already sent a few pre-orders today. DM us on Instagram.', busy:'we\'re swamped, try again in a minute',
      closed:'pre-orders just closed. follow us for the next drop.', promo_used:'your code was already used, remove it and try again',
      promo_reserved:'your code is already on another pre-order, remove it and try again', promo_not_found:'your code is not valid, remove it and try again',
      delivery_off:'delivery is paused right now. pick pickup, or try again later.' };
    const fields = { phone:'that phone number looks off', zone:'pick your area again', address:'add your street and building number', pay:'pick how you\'ll pay' };
    if (r.status !== 'ok'){ m.textContent = fields[r.field] || errs[r.status] || 'something went wrong, try again'; btn.disabled = false; btn.textContent = 'Send pre-order'; return }
    const mine = store.get('capshit_orders', []); mine.unshift({ ref:r.ref, at:Date.now() }); store.set('capshit_orders', mine.slice(0, 5));
    cart = []; promo = null; saveCart(); renderCart(); step = 'done';
    $('#drawerTitle').textContent = 'locked in';
    $('#drawerBody').innerHTML = `<div class="success"><div style="font-size:54px">🧢</div><div class="h">that's a hit.</div>
      <p>your pre-order code</p><div class="ref">${esc(r.ref)}</div>
      ${r.grand_total != null ? `<p class="grand">total <b>${egp(r.grand_total)}</b>${r.delivery_fee ? ` <span class="muted">(incl. ${egp(r.delivery_fee)} delivery)</span>` : ''}${r.has_tba ? ' + the xmas cap' : ''}</p>` : ''}
      <p class="muted">Screenshot this. We'll call you on <b>${esc(phone)}</b> to confirm. Nothing to pay yet.</p><br>
      <a class="btn small blue" href="${esc(C.IG_URL)}" target="_blank" rel="noopener">Follow ${esc(C.IG_HANDLE)}</a></div>`;
    $('#drawerFoot').innerHTML = `<button class="btn" data-close style="width:100%;justify-content:center">Back to the site</button>`;
    confetti();
  }catch(err){ m.textContent = 'connection problem, try again'; btn.disabled = false; btn.textContent = 'Send pre-order' }
}

/* drawer / modal open-close */
function openDrawer(){ if (PHONE.matches) $('#toast').classList.remove('on'); if (step === 'done'){ step = 'cart' } if (step === 'cart') renderCart(); $('#drawer').classList.add('on'); $('#scrim').classList.add('on'); $('#drawer').setAttribute('aria-hidden', 'false'); $('#drawer').inert = false; lockPage(true) }
function closeAll(){ lockPage(false); if (PHONE.matches) $('#drawer').inert = true; $('#drawer').classList.remove('on'); $('#trackModal').classList.remove('on'); $('#scrim').classList.remove('on'); $('#drawer').setAttribute('aria-hidden', 'true'); if (step === 'form') { step = 'cart'; renderCart() } }
$('#cartBtn').onclick = openDrawer;
document.addEventListener('click', e => { if (e.target.closest('[data-open-cart]')) openDrawer() }); $('#scrim').onclick = closeAll;
document.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeAll();
  const o = e.target.closest('[data-open="track"]'); if (o){ e.preventDefault(); const last = store.get('capshit_orders', [])[0]; if (last) $('#tRef').value = last.ref;
    const me = store.get('capshit_me', {}); if (me.phone) $('#tPhone').value = me.phone; $('#trackModal').classList.add('on'); $('#scrim').classList.add('on'); lockPage(true) } });
document.addEventListener('keydown', e => { if (e.key === 'Escape'){ closeAll(); setMenu(false) } });
// phones: promo codes in caps, and keep the focused field above the keyboard
document.addEventListener('input', e => { if (PHONE.matches && e.target.id === 'promoIn'){ const i = e.target, at = i.selectionStart; i.value = i.value.toUpperCase(); i.setSelectionRange(at, at) } });
document.addEventListener('focusin', e => { const el = e.target;
  if (PHONE.matches && el.matches('input, textarea') && el.closest('.drawer, .modal')) setTimeout(() => el.scrollIntoView({ block:'center', behavior:'smooth' }), 320) });
const trackOut = () => { let o = $('#tOut'); if (!o){ $('#tMsg').insertAdjacentHTML('afterend', '<div id="tOut" class="t-out"></div>'); o = $('#tOut') } return o };
const shortDate = iso => new Date(iso).toLocaleDateString('en-GB', { day:'numeric', month:'short', timeZone:'Africa/Cairo' }).toLowerCase();
let tracked = null;
$('#tGo').onclick = async () => {
  const m = $('#tMsg'), out = trackOut(); m.className = 'msg'; m.textContent = 'checking…'; out.innerHTML = '';
  const body = { p_ref:$('#tRef').value.trim(), p_phone:$('#tPhone').value.trim() };
  try{
    let r; try{ r = await rpc('preorder_track_v2', body) }catch(e){ r = await rpc('preorder_track', body) }   // older HQ: no delivery tracking yet
    const words = { new:'received ✓ we\'ll contact you soon', contacted:'we reached out, check your phone/DMs', confirmed:'confirmed ✓ see you soon',
                    fulfilled:'done. enjoy your bad influence 🧢', cancelled:'cancelled. DM us if that\'s a mistake' };
    if (r.status !== 'ok'){ m.className = 'msg err'; m.textContent = 'no order with that code and phone'; tracked = null; return }
    tracked = { ...r, phone:body.p_phone };
    const d = r.delivery, bar = (steps, reached) => `<ol class="t-steps" style="--n:${steps.length}">${steps.map(([label, when], i) =>
      `<li class="${i <= reached ? 'done' : ''}${i === reached ? ' now' : ''}"><b>${label}</b><small>${when || ''}</small></li>`).join('')}</ol>`;
    const placed = r.created_at ? shortDate(r.created_at) : '';
    if (!r.fulfillment || (r.state === 'cancelled' && !d)){   // older HQ (no step data) or a cancelled order: one line
      m.className = r.state === 'cancelled' ? 'msg err' : 'msg ok'; m.innerHTML = codeify(esc(r.ref + ': ' + (words[r.state] || r.state))) }
    else if (!d && r.fulfillment === 'pickup'){
      m.className = 'msg ok'; m.innerHTML = codeify(esc(r.ref)) + ' · pickup';
      out.innerHTML = bar([['received', placed], ['confirmed', ''], ['picked up', '']], { new:0, contacted:0, confirmed:1, fulfilled:2 }[r.state] ?? 0)
        + `<p class="muted">${r.state === 'fulfilled' ? 'picked up. enjoy your bad influence 🧢' : r.state === 'confirmed' ? 'confirmed ✓ bring your PO- code to the stand or the meetup.' : 'we\'ll call you to agree on the place and time.'}</p>`.replace('PO-', '<span class="code">PO-</span>');
    }
    else if (!d){   // delivery order HQ hasn't confirmed yet
      m.className = 'msg ok'; m.innerHTML = codeify(esc(r.ref)) + ' · delivery';
      out.innerHTML = bar([['received', placed], ['confirmed', ''], ['packing', ''], ['on the way', ''], ['delivered', '']], r.state === 'confirmed' ? 1 : 0)
        + `<p class="muted">${r.state === 'contacted' ? 'we reached out, check your phone.' : 'we\'ll call you to confirm, then it\'s on its way.'}</p>`;
    }
    else {
      m.className = 'msg ok'; m.innerHTML = codeify(esc(r.ref)) + (d.zone ? ' · ' + esc(d.zone.toLowerCase()) : '');
      const tl = d.timeline || [], at = st => { const e = tl.filter(x => x.status === st).pop(); return e ? shortDate(e.at) : '' };
      const order = ['confirmed', 'processing', 'out_for_delivery', 'delivered'], reached = (d.status === 'failed' ? 2 : order.indexOf(d.status)) + 1;
      const fails = tl.filter(x => x.status === 'failed');
      out.innerHTML = (['returned', 'cancelled'].includes(d.status)
          ? `<p class="t-end">${d.status === 'returned' ? 'this one came back to us. DM us and we\'ll sort it out.' : 'cancelled. DM us if that\'s a mistake.'}</p>`
          : bar([['received', placed], ['confirmed', at('confirmed')], ['packing', at('processing')], ['on the way', at('out_for_delivery')], ['delivered', at('delivered')]], reached))
        + (fails.length ? `<p class="t-fail">${fails.map(x => `<span class="dot"></span>We tried on ${shortDate(x.at)} and couldn't reach you.`).join('<br>')}${d.status === 'failed' ? ' We\'ll try again.' : ''}</p>` : '')
        + (d.status === 'out_for_delivery' ? '<p class="muted">the courier will call you before arriving.</p>' : '');
    }
    if (r.state === 'fulfilled' && r.items) out.insertAdjacentHTML('beforeend', `<button class="btn small blue" id="rpOpen" type="button" style="margin-top:12px">Report a problem</button>`);
  }catch(e){ m.className = 'msg err'; m.textContent = 'connection problem, try again' }
};
// report a problem with a delivered / picked-up order (PO- code + phone already checked above)
document.addEventListener('click', async e => {
  if (e.target.id === 'rpOpen' && tracked){
    const items = tracked.items || [];
    e.target.outerHTML = `<form id="rpForm" class="rp" novalidate>
      <label class="field"><span>what happened?</span><select name="reason">
        <option value="production_defect">Something's wrong with the cap (defect)</option><option value="wrong_item">I got the wrong cap</option>
        <option value="damaged_in_delivery">It arrived damaged</option><option value="change_of_mind">I changed my mind (unworn)</option></select></label>
      ${items.length > 1 ? `<label class="field"><span>which cap?</span><select name="item">${items.map(i => `<option value="${i.item_id}">${esc(i.name)}</option>`).join('')}</select></label>` : ''}
      <label class="field" id="rpDesc"><span>tell us more</span><textarea name="desc" rows="3" maxlength="1000" placeholder="what's wrong, and since when?"></textarea></label>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button class="btn" type="submit" style="width:100%;justify-content:center">Send</button><p class="msg" id="rpMsg"></p></form>`;
    return;
  }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'rpForm') return;
  e.preventDefault();
  const f = e.target, m = $('#rpMsg'), items = tracked.items || [], desc = f.desc.value.trim();
  if (desc.length < 10){ $('#rpDesc').classList.add('bad'); m.className = 'msg err'; m.textContent = 'a few more words please (at least 10 characters)'; return }
  const b = f.querySelector('button'); b.disabled = true; m.className = 'msg'; m.textContent = 'sending…';
  try{
    const r = await rpc('return_request_submit', { p_ref:tracked.ref, p_phone:tracked.phone, p_reason:f.reason.value, p_description:desc,
      p_item_id:f.item ? Number(f.item.value) : (items[0] ? items[0].item_id : null), p_qty:1, p_hp:f.website.value });
    if (r.status === 'ok'){
      f.outerHTML = `<div class="rp-ok"><p>Got it. Your return code:</p><div class="ref">${esc(r.ref)}</div>
        <p class="muted">send 2–3 photos to <a href="${esc(C.IG_URL)}" target="_blank" rel="noopener">${esc(C.IG_HANDLE)}</a> on instagram<span class="wa-only"> or whatsapp</span> with your <span class="code">RT-</span> code. We'll get back to you.</p></div>`;
      return }
    const msgs = { too_late:`sorry, it's been more than ${r.days} days, so this one is outside our return window. DM us anyway.`,
      not_received_yet:'this order hasn\'t been delivered yet. track it above.', too_many:'you sent a few reports today already. DM us on instagram.',
      not_found:'we couldn\'t find that order. check the code and phone.', invalid:r.field === 'description' ? 'a few more words please' : 'check the form' };
    m.className = 'msg err'; m.textContent = msgs[r.status] || 'something went wrong, try again';
  }catch(err){ m.className = 'msg err'; m.textContent = 'connection problem, try again' }
  b.disabled = false;
});

/* ---------------- cap pages: /cap/<name> ---------------- */
const HOME_TITLE = document.title;
let homeY = 0;
const capSlug = () => { const m = location.pathname.match(/^\/cap\/([^/]+)\/?$/); return m ? decodeURIComponent(m[1]).toLowerCase() : null };
const priceHTML = it => it.price == null ? 'TBA' : (it.compare_at_price ? `<s class="was">${it.compare_at_price}</s> ` : '') + `${it.price} <small>EGP</small>`;
function renderCap(slug){
  const v = $('#capView');
  if (!CAT.items.length){ v.innerHTML = `<div class="wrap"><div class="loading-card" style="height:520px"></div></div>`; return }
  const it = CAT.items.find(i => slugify(i.name) === slug);
  if (!it){
    document.title = "cap not found · cap'S,hit";
    v.innerHTML = `<div class="wrap cap-missing"><div class="h">No cap here.</div><p class="muted" style="font-size:16px">That cap doesn't exist (or it sold out of existence).</p><br><a class="btn" href="shop">See the lineup →</a></div>`;
    return;
  }
  const soon = it.status === 'coming_soon', photos = photosOf(it), name = esc(it.name);
  document.title = it.name.toLowerCase() + " · cap'S,hit";
  const slides = soon
    ? [`<div class="slide mystery">${capSVG(it.color, {logo:false})}<span class="q">?</span></div>`]
    : photos.length
      ? photos.map((src, i) => `<div class="slide" style="background:${shade(it.color, 120)}"><img src="${esc(src)}" width="1024" height="1024"${srcsetAttr(src, '(max-width: 767px) 100vw, 640px')} alt="${name}, photo ${i + 1} of ${photos.length}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}></div>`)
      : [`<div class="slide" style="background:${shade(it.color, 120)}">${capSVG(it.color)}</div>`];
  const many = slides.length > 1;
  const off = it.compare_at_price ? Math.round(100 - it.price / it.compare_at_price * 100) : 0;
  const closed = !CAT.preorders_open;
  const others = CAT.items.filter(o => o !== it);
  v.innerHTML = `<div class="wrap">
    <a class="back" href="shop">← all caps</a>
    <div class="cap-layout">
      <div class="gal" aria-roledescription="carousel" aria-label="${name} photos">
        <div class="gal-main"><div class="gal-track" id="galTrack" tabindex="0">${slides.join('')}</div>
        ${many ? `<button class="arrow prev" id="galPrev" aria-label="Previous photo" disabled>‹</button><button class="arrow next" id="galNext" aria-label="Next photo">›</button>
          <span class="counter" id="galCount">1 / ${slides.length}</span>` : ''}</div>
        ${many ? `<div class="thumbs" id="galThumbs">${photos.map((src, i) => `<button class="${i ? '' : 'on'}" data-go="${i}" aria-label="Photo ${i + 1}"><img src="${esc(PHONE.matches && sizedSrc(src, 200) || src)}" data-full="${esc(src)}" width="200" height="200" alt="" loading="eager"></button>`).join('')}</div>` : ''}
      </div>
      <div class="cap-info">
        <span class="kicker">${soon ? 'coming soon' : 'the lineup'}</span>
        <h1 class="h">${name}</h1>
        <div class="price">${priceHTML(it)}${off ? `<span class="off">−${off}%</span>` : ''}</div>
        <p class="about">${esc(it.description || (soon
          ? "A limited cap we're keeping under wraps. Reserve one now and you're first in line when it drops; price confirmed at launch."
          : "One size, adjustable strap, zero seriousness. Built for people who'd rather have a good time than behave."))}</p>
        <div class="buy">
          <button class="btn" data-add="${it.id}" ${closed ? 'disabled' : ''}>${closed ? 'Pre-orders closed' : soon ? 'Reserve it 🎁' : 'Add to cart +'}</button>
          <button class="btn blue" data-open-cart>View cart</button>
        </div>
        <ul class="facts">
          <li><b>Fit</b><span>One size, adjustable strap.</span></li>
          <li><b>Pay</b><span><span class="d-only">Nothing online. We call to confirm, you pay on pickup or delivery: cash, InstaPay, Vodafone Cash, Orange Cash or card.</span><span class="m-only">Pay on pickup or delivery: cash, InstaPay, Vodafone Cash, Orange Cash or card.</span></span></li>
          <li><b>Codes</b><span>Got a <b class="code" style="font-family:inherit">HIT-</b> code from the game? Add it in the cart.</span></li>
        </ul>
      </div>
    </div>
    ${others.length ? `<div class="more"><span class="kicker">keep scrolling, keep shopping</span><h2 class="h">more bad influence.</h2>
      <div class="more-grid">${others.map(o => { const s = o.status === 'coming_soon';
        return `<a href="${capHref(o)}"><div class="pic${s ? ' mystery' : ''}" style="${s ? '' : `background:${shade(o.color, 120)}`}">${s ? capSVG(o.color, {logo:false}) : capPic(o, undefined, '46vw')}</div>
          <div class="name"><b>${esc(o.name)}</b><span>${o.price == null ? 'TBA' : o.price + ' EGP'}</span></div></a>` }).join('')}</div></div>` : ''}
  </div>`;
  if (many) setupGallery(slides.length);
  setupBuyBar(it, closed, soon);
}
// phones: a buy bar pinned to the bottom while the inline "add to cart" is off screen
let buyObs;
function setupBuyBar(it, closed, soon){
  const old = $('#buyBar'); if (old) old.remove(); if (buyObs) buyObs.disconnect();
  if (!PHONE.matches || !('IntersectionObserver' in window)) return;
  const bar = document.createElement('div'); bar.id = 'buyBar'; bar.className = 'buybar';
  bar.innerHTML = `<div class="buybar-price">${priceHTML(it)}</div><button class="btn" data-add="${it.id}" ${closed ? 'disabled' : ''}>${closed ? 'Closed' : soon ? 'Reserve it 🎁' : 'Add to cart +'}</button>`;
  document.body.appendChild(bar);
  buyObs = new IntersectionObserver(([e]) => bar.classList.toggle('on', e.intersectionRatio < .98), { threshold:[0, .98] });
  buyObs.observe($('.cap-info .buy'));
}
function setupGallery(n){
  const track = $('#galTrack'), prev = $('#galPrev'), next = $('#galNext'), count = $('#galCount'), thumbs = $$('#galThumbs button');
  let cur = 0;
  const go = i => { i = Math.max(0, Math.min(n - 1, i)); track.scrollTo({ left:i * track.clientWidth }) };
  const sync = () => { const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (i === cur) return; cur = i;
    prev.disabled = i === 0; next.disabled = i === n - 1; count.textContent = (i + 1) + ' / ' + n;
    thumbs.forEach((b, k) => b.classList.toggle('on', k === i)); thumbs[i] && thumbs[i].scrollIntoView({ block:'nearest', inline:'nearest' }) };
  track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive:true });
  prev.onclick = () => go(cur - 1); next.onclick = () => go(cur + 1);
  thumbs.forEach(b => b.onclick = () => go(+b.dataset.go));
  track.addEventListener('keydown', e => { if (e.key === 'ArrowLeft'){ e.preventDefault(); go(cur - 1) } else if (e.key === 'ArrowRight'){ e.preventDefault(); go(cur + 1) } });
  addEventListener('resize', () => track.scrollTo({ left:cur * track.clientWidth, behavior:'instant' }));
}
function route(fromHistory){
  const slug = capSlug(), wasCap = document.body.classList.contains('on-cap');
  if (slug){
    if (!wasCap) homeY = scrollY;
    document.body.classList.add('on-cap'); renderCap(slug);
    if (!fromHistory || !wasCap) scrollTo({ top:0, behavior:'instant' });
    return;
  }
  document.body.classList.remove('on-cap'); document.title = HOME_TITLE;
  const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
  requestAnimationFrame(() => target ? target.scrollIntoView() : wasCap ? scrollTo({ top:homeY, behavior:'instant' }) : !fromHistory && scrollTo({ top:0, behavior:'instant' }));
}
if ($('#capView')){
  // on the shop page, moving between the lineup (/shop) and a cap (/cap/<name>) happens without reloading
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return;
    const u = new URL(a.href, location.href); if (u.origin !== location.origin) return;
    if (!/^\/cap\/[^/]+\/?$/.test(u.pathname) && !/^\/shop\/?$/.test(u.pathname)) return;
    e.preventDefault(); closeAll(); $('#links').classList.remove('open');
    if (u.pathname + u.hash !== location.pathname + location.hash) history.pushState(null, '', u.pathname + u.hash);
    route();
  });
  addEventListener('popstate', () => { if (menuViaBack){ menuViaBack = false; return } route(true) });
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  route(true);
}

/* ---------------- snow ---------------- */
function snow(id){
  // one snowfall over the whole site; it stays put while the page scrolls under it
  const cv = document.getElementById(id); if (!cv || matchMedia('(prefers-reduced-motion: reduce)').matches) { cv && cv.remove(); return; }
  const ctx = cv.getContext('2d'); let W, H, d, flakes = [];
  const size = () => { d = PHONE.matches ? 1 : Math.min(2, devicePixelRatio || 1); W = cv.width = innerWidth * d; H = cv.height = innerHeight * d;
    const n = Math.round(Math.min(140, Math.max(45, innerWidth * innerHeight / 9000)) * (PHONE.matches ? .4 : 1));
    flakes = Array.from({ length:n }, () => ({ x:Math.random() * W, y:Math.random() * H, r:(Math.random() * 2.2 + .8) * d, s:Math.random() * .6 + .3, w:Math.random() * 6 })) };
  size(); let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(size, 150) });
  let live = true, running = false;
  if (PHONE.matches && 'IntersectionObserver' in window){
    const seen = new Set(); live = false;
    const io = new IntersectionObserver(es => { es.forEach(e => e.isIntersecting ? seen.add(e.target) : seen.delete(e.target));
      live = seen.size > 0; if (!live) ctx.clearRect(0, 0, W, H); else if (!running) loop() });
    $$('.hero, #xmas, .site-foot, .about-hero').forEach(el => io.observe(el));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && live && !running) loop() });
  loop();
  function loop(){ if (!live || document.hidden){ running = false; return } running = true; { ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.shadowColor = 'rgba(35,66,125,.45)'; ctx.shadowBlur = 3 * d;
    for (const f of flakes){ f.y += f.s * d; f.w += .02; f.x += Math.sin(f.w) * .4; if (f.y > H){ f.y = -5; f.x = Math.random() * W }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fill() } } requestAnimationFrame(loop) }
}
snow('snowAll');

/* ---------------- santa hat on the hero mark ---------------- */
addEventListener('DOMContentLoaded', () => {
  const root = $('#heroHat'); if (!root || !window.SantaHatLogo) return;
  let timers = [], auto = true;
  const stop = () => { auto = false; timers.forEach(clearTimeout); timers = []; };
  const hat = SantaHatLogo.mount(root, {
    src: 'assets/mark.webp', hat: 'assets/santa-hat.svg', alt: "cap'S,hit logo wearing a Santa hat",
    actionLabel: 'Toss the Santa hat',
    // where the mark sits (matches .stage .mark; the hat layer reaches 12% past the stage on every side)
    logoSize: 0.4731, logoMaxWidth: 0.5, logoX: 0.5, logoBase: 0.6747, fadeIn: false,
    // the hat lands on the pink cap's crown and tilts with it
    hatX: 1.04, hatY: -0.045, hatWidth: 0.613, hatAnchor: [0.404, 0.8], hatRotate: 16,
    hatTail: [[0.70, 0.10], [0.70, 0.36], [0.78, 0.50], [0.77, 0.80], [1, 0.80], [1, 0.20], [0.86, 0.04]],
    snow: 0, delay: 0.6,
    onReady: () => $('#heroStage').classList.add('hat-on'),
    onUser: stop,
    onLand: () => { if (!auto) return; timers = [setTimeout(() => hat && hat.tip(), 2300), setTimeout(() => { hat && hat.toss(); stop(); }, 4400)]; },
  });
});

function confetti(){
  const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;inset:0;z-index:70;pointer-events:none'; document.body.appendChild(cv);
  const ctx = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight; const cols = ['#FCFC62', '#23427D', '#A6CFD5', '#B23A3A', '#fff'];
  const ps = Array.from({ length:140 }, () => ({ x:innerWidth / 2, y:innerHeight / 3, vx:(Math.random() - .5) * 14, vy:Math.random() * -12 - 4, r:Math.random() * 7 + 4, c:cols[Math.random() * 5 | 0], a:Math.random() * 6 }));
  let t = 0; (function f(){ ctx.clearRect(0, 0, cv.width, cv.height); ps.forEach(p => { p.vy += .35; p.x += p.vx; p.y += p.vy; p.a += .2;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore() });
    if (++t < 160) requestAnimationFrame(f); else cv.remove() })();
}

/* ---------------- the tree (home page only) ---------------- */
if ($('#treeBox')){
const STICKERS = ['logo-badge','bad-choices','bad-influ-ence','hit-or-shit','mascot','no-cap','brain-freeze','caps-lock','hit','warning',
  'not-serious-seal','zero-fs','wordmark','ar-3adi','ar-mesh-far2a','aura','hats-off','side-quest','wanted','ticket','cap-arc',
  'dress-code','loading','insert-cap','no-kpis','name-trouble','heads-up','advisory'].filter(s => !(C.CLEAN_MODE && s === 'zero-fs'));
const bauble = (fill, ring) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120"><rect x="38" y="4" width="24" height="18" rx="4" fill="#070707"/><circle cx="50" cy="68" r="44" fill="${fill}" stroke="#070707" stroke-width="6"/><path d="M14 60 Q50 80 86 60" fill="none" stroke="${ring}" stroke-width="9"/><circle cx="34" cy="50" r="8" fill="#fff" opacity=".7"/></svg>`);
const ORNAMENTS = [
  { id:'o-yellow', src:bauble('#FCFC62', '#23427D'), w:.11 }, { id:'o-blue', src:bauble('#23427D', '#FCFC62'), w:.11 },
  { id:'o-light', src:bauble('#A6CFD5', '#ffffff'), w:.11 }, { id:'o-red', src:bauble('#B23A3A', '#FCFC62'), w:.11 },
  { id:'o-cap', src:'data:image/svg+xml,' + encodeURIComponent(capSVG('#FCFC62').replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')), w:.18 }];
const ALL = [...ORNAMENTS, ...STICKERS.map(s => ({ id:s, src:'assets/stickers/' + s + '.webp', w:.22 }))];
const srcOf = id => (ALL.find(a => a.id === id) || {}).src;
const box = $('#treeBox'), layer = $('#placed');
let tree = store.get('capshit_tree', []);   // [{id, x, y, w, r}]  x,y = centre in % of box, w = % of box width
let sel = -1;
// fairy lights
$('#lights').innerHTML = [[150,176],[200,190],[250,178],[128,268],[176,288],[226,290],[276,276],[104,366],[156,388],[206,396],[256,390],[304,372]]
  .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="7" fill="${['#ffffff','#23427D','#B23A3A'][i % 3]}" stroke="#070707" stroke-width="3"><animate attributeName="opacity" values="1;.35;1" dur="${1.4 + (i % 4) * .35}s" repeatCount="indefinite"/></circle>`).join('');

$('#tray').innerHTML = ALL.map(a => `<button data-st="${a.id}" title="hang it"><img src="${a.src}" alt="${a.id.replace(/^o-/, '').replace(/-/g, ' ')} sticker" loading="lazy"></button>`).join('');
$('#tray').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (!b) return;
  const a = ALL.find(x => x.id === b.dataset.st); const p = spot();
  tree.push({ id:a.id, x:p.x, y:p.y, w:a.w * 100, r:Math.round((Math.random() - .5) * 30) }); sel = tree.length - 1; saveTree(); drawTree();
  if (innerWidth < 900) box.scrollIntoView({ behavior:'smooth', block:'center' }); });
function spot(){ // random point inside the tree triangle (in % of the 400x500 artboard)
  for (;;){ const y = 16 + Math.random() * 62, half = (y - 14) * .62, x = 50 + (Math.random() * 2 - 1) * half; if (half > 4) return { x, y } } }
function saveTree(){ store.set('capshit_tree', tree) }
function drawTree(){
  layer.innerHTML = tree.map((s, i) => `<div class="placed${i === sel ? ' sel' : ''}" data-i="${i}" style="left:${s.x}%;top:${s.y}%;width:${s.w}%;transform:translate(-50%,-50%) rotate(${s.r}deg)"><img src="${srcOf(s.id)}" alt=""></div>`).join('');
  $('#selTools').classList.toggle('on', sel >= 0); $('#treeHint').style.opacity = tree.length ? 0 : 1;
  $('#placedCount').textContent = tree.length ? `· ${tree.length} on the tree` : '';
}
let drag = null;
layer.addEventListener('pointerdown', e => {
  const el = e.target.closest('.placed'); if (!el) return; e.preventDefault();
  sel = +el.dataset.i; const r = box.getBoundingClientRect(), s = tree[sel];
  drag = { el, dx:e.clientX - (r.left + s.x / 100 * r.width), dy:e.clientY - (r.top + s.y / 100 * r.height) };
  el.setPointerCapture(e.pointerId); layer.querySelectorAll('.placed').forEach(p => p.classList.toggle('sel', p === el)); el.classList.add('drag');
  $('#selTools').classList.add('on');
});
layer.addEventListener('pointermove', e => { if (!drag) return; const r = box.getBoundingClientRect(), s = tree[sel];
  s.x = Math.max(0, Math.min(100, (e.clientX - drag.dx - r.left) / r.width * 100)); s.y = Math.max(0, Math.min(100, (e.clientY - drag.dy - r.top) / r.height * 100));
  drag.el.style.left = s.x + '%'; drag.el.style.top = s.y + '%'; });
const endDrag = () => { if (!drag) return; drag.el.classList.remove('drag'); drag = null; saveTree() };
layer.addEventListener('pointerup', endDrag); layer.addEventListener('pointercancel', endDrag);
box.addEventListener('pointerdown', e => { if (!e.target.closest('.placed')){ sel = -1; drawTree() } });
$('#selTools').addEventListener('click', e => { const a = e.target.closest('[data-act]')?.dataset.act; if (!a || sel < 0) return; const s = tree[sel];
  if (a === 'rotL') s.r -= 15; if (a === 'rotR') s.r += 15; if (a === 'smaller') s.w = Math.max(6, s.w * .85); if (a === 'bigger') s.w = Math.min(60, s.w * 1.18);
  if (a === 'front'){ tree.push(tree.splice(sel, 1)[0]); sel = tree.length - 1 }
  if (a === 'del'){ tree.splice(sel, 1); sel = -1 }
  saveTree(); drawTree(); });
$('#clearBtn').onclick = () => { if (tree.length && !confirm('Take everything off the tree?')) return; tree = []; sel = -1; saveTree(); drawTree() };
$('#autoBtn').onclick = () => { const pick = [...ALL].sort(() => Math.random() - .5).slice(0, 9);
  pick.forEach(a => { const p = spot(); tree.push({ id:a.id, x:p.x, y:p.y, w:a.w * 92, r:Math.round((Math.random() - .5) * 34) }) }); sel = -1; saveTree(); drawTree(); toast('✨ decorated. badly.') };
drawTree();

// export 1080x1350 PNG: header + tree + stickers + footer
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src });
async function renderTreePNG(){
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
  await document.fonts.ready;
  ctx.fillStyle = '#A6CFD5'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#070707'; ctx.font = '76px "Archivo Black", "Arial Black", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('my cap\'S,hit tree.', W / 2, 118);
  const tx = 104, ty = 160, tw = 872, th = 1090, rad = 44;          // tree card (4:5)
  ctx.fillStyle = '#070707'; roundRect(ctx, tx + 14, ty + 14, tw, th, rad); ctx.fill();
  ctx.save(); roundRect(ctx, tx, ty, tw, th, rad); ctx.clip();
  const svg = new XMLSerializer().serializeToString($('#treeSvg')).replace(/<animate[^>]*\/>/g, '');
  const timg = await loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')));
  ctx.drawImage(timg, tx, ty, tw, th);
  for (const s of tree){ const img = await loadImg(srcOf(s.id)); const w = s.w / 100 * tw, h = w * img.naturalHeight / img.naturalWidth;
    ctx.save(); ctx.translate(tx + s.x / 100 * tw, ty + s.y / 100 * th); ctx.rotate(s.r * Math.PI / 180);
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowOffsetX = 4; ctx.shadowOffsetY = 6; ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore() }
  ctx.restore(); ctx.lineWidth = 7; ctx.strokeStyle = '#070707'; roundRect(ctx, tx, ty, tw, th, rad); ctx.stroke();
  ctx.fillStyle = '#23427D'; ctx.font = '34px "Archivo Black", "Arial Black", sans-serif'; ctx.fillText(C.IG_HANDLE + '  ·  decorate yours at ' + (C.SITE_NAME || location.host.replace(/^www\./, '')), W / 2, H - 30);
  return cv;
}
function roundRect(c, x, y, w, h, r){ c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath() }
$('#downloadBtn').onclick = async () => {
  if (!tree.length) return toast('hang at least one sticker first');
  const b = $('#downloadBtn'); b.disabled = true; b.textContent = 'wrapping it…';
  try{ const cv = await renderTreePNG(); const a = document.createElement('a'); a.download = 'my-capshit-tree.png'; a.href = cv.toDataURL('image/png'); a.click(); toast('downloaded 🎄 post it & tag us') }
  catch(e){ toast('could not export, try again') }
  b.disabled = false; b.textContent = '⬇ download my tree';
};
if (navigator.canShare && navigator.canShare({ files:[new File([''], 'x.png', { type:'image/png' })] })){
  $('#shareBtn').hidden = false;
  $('#shareBtn').onclick = async () => { if (!tree.length) return toast('hang at least one sticker first');
    try{ const cv = await renderTreePNG(); const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      await navigator.share({ files:[new File([blob], 'my-capshit-tree.png', { type:'image/png' })], text:'my cap\'S,hit tree 🎄 ' + C.IG_HANDLE }) }catch(e){} };
}

}

if (PHONE.matches){
  $$('.faq').forEach(g => { const ds = [...g.querySelectorAll('details')]; ds.forEach(d => d.addEventListener('toggle', () => { if (d.open) ds.forEach(o => { if (o !== d) o.open = false }) })) });
  $$('.foot-col').forEach(col => { const h = col.querySelector('h2'); if (!h) return;
    col.classList.add('acc');
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'foot-toggle'; btn.textContent = h.textContent; btn.setAttribute('aria-expanded', 'false');
    h.textContent = ''; h.appendChild(btn);
    btn.addEventListener('click', () => btn.setAttribute('aria-expanded', String(col.classList.toggle('open')))) });
  // the closed cart can't be reached with a keyboard or a screen reader
  $('#drawer').inert = true;
}

if (DEMO) document.body.insertAdjacentHTML('beforeend', '<div class="demo">demo mode · nothing is saved</div>');
loadCatalog();

/* ---------------- phones: nicer scrolling ---------------- */
// while the cart or the tracking popup is open, the page behind stays put
function lockPage(on){ document.documentElement.classList.toggle('lock', !!on && PHONE.matches) }
// the top bar slides away while you scroll down and comes back as soon as you scroll up
(() => {
  const nav = $('nav'); if (!nav) return;
  let lastY = scrollY, ticking = false, pressing = false;
  // a finger held on something (e.g. dragging a sticker on the tree) freezes the bar; scrolling releases the press
  addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') pressing = true }, { passive:true });
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => { pressing = false; lastY = scrollY }, { passive:true }));
  const update = () => { ticking = false; const y = scrollY, dy = y - lastY;
    if (pressing){ lastY = y; return }
    if (!PHONE.matches || y < 140 || menuState || document.documentElement.classList.contains('lock')) nav.classList.remove('nav-hide');
    else if (dy > 8) nav.classList.add('nav-hide');
    else if (dy < -8) nav.classList.remove('nav-hide');
    if (Math.abs(dy) > 8) lastY = y;
    toTop && toTop.classList.toggle('on', PHONE.matches && y > innerHeight * 2) };
  // a floating "back to top" button on long pages
  const toTop = document.createElement('button');
  toTop.type = 'button'; toTop.className = 'to-top'; toTop.setAttribute('aria-label', 'Back to top'); toTop.textContent = '↑';
  toTop.onclick = () => scrollTo({ top:0, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  document.body.appendChild(toTop);
  addEventListener('scroll', () => { if (!ticking){ ticking = true; requestAnimationFrame(update) } }, { passive:true });
  // jumping to a section (menu links, #faq…) shouldn't leave the bar hidden over the heading
  addEventListener('hashchange', () => nav.classList.remove('nav-hide'));
})();
})();
