// ===== cap'S,hit — winter festival snow =====
// Usage: <script src="snow.js" defer></script>  (after config.js)
// Soft flakes drift and sway over the page. Off during the game and the win form (body.focus),
// off for people who ask for reduced motion, paused when the tab is hidden. CAPSHIT_CONFIG.SNOW = false turns it off.
(() => {
  const C = window.CAPSHIT_CONFIG || {};
  if (C.SNOW === false) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, DPR = 1, flakes = [], last = 0, raf = 0;

  const R = (a, b) => a + Math.random() * (b - a);
  function make(top){
    const big = Math.random() < 0.12;                 // a few chunky ❄ flakes, the rest soft dots
    return {
      x: R(0, W), y: top ? R(-H, 0) : R(0, H),
      r: big ? R(7, 11) : R(1.2, 3.4),
      big, vy: big ? R(22, 38) : R(18, 55),
      sway: R(8, 26), freq: R(0.4, 1.1), ph: R(0, 6.28),
      a: big ? R(0.55, 0.85) : R(0.45, 0.95), rot: R(0, 6.28), vr: R(-0.6, 0.6)
    };
  }
  function resize(){
    DPR = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const want = Math.min(140, Math.round(W * H / 7000));   // density scales with screen size
    while (flakes.length < want) flakes.push(make(false));
    flakes.length = want;
  }
  function frame(now){
    const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
    raf = requestAnimationFrame(frame);
    if (document.body.classList.contains('focus')){ ctx.clearRect(0, 0, W, H); return; }
    ctx.clearRect(0, 0, W, H);
    const t = now / 1000;
    for (const f of flakes){
      f.y += f.vy * dt; f.rot += f.vr * dt;
      const x = f.x + Math.sin(t * f.freq + f.ph) * f.sway;
      if (f.y - f.r > H){ Object.assign(f, make(true), { y: -f.r - R(0, 40) }); continue; }
      ctx.globalAlpha = f.a;
      if (f.big){
        ctx.save(); ctx.translate(x, f.y); ctx.rotate(f.rot);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++){                    // simple 6-arm flake
          ctx.rotate(Math.PI / 3);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -f.r);
          ctx.moveTo(0, -f.r * 0.55); ctx.lineTo(-f.r * 0.28, -f.r * 0.78);
          ctx.moveTo(0, -f.r * 0.55); ctx.lineTo(f.r * 0.28, -f.r * 0.78); ctx.stroke();
        }
        ctx.restore();
      } else {
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 150); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(raf); else { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
  resize(); raf = requestAnimationFrame(frame);
})();
