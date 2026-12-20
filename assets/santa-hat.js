/* cap'S,hit: a Santa hat that drops onto the logo.
   Plain-JS port of the SantaHatLogo React component (no build step on this site).
   Usage: SantaHatLogo.mount(rootElement, { src, hat, ...options }) → { replay, tip, toss, destroy }
   Hover tips the hat, click / tap tosses it. Respects prefers-reduced-motion. */
(function () {
  const TAU = Math.PI * 2, DROP = 0.7, FALL = 0.62, TOSS = 0.78;
  const STYLE = `.shl-root{position:relative;display:block;overflow:hidden;isolation:isolate;touch-action:pan-y}
.shl-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
.shl-hit{position:absolute;margin:0;padding:0;border:0;background:transparent;border-radius:12%;cursor:pointer;-webkit-tap-highlight-color:transparent}
.shl-hit:focus-visible{outline:3px solid #FCFC62;outline-offset:6px}`;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  function softDot(size, core) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    if (g) { const h = size / 2, f = g.createRadialGradient(h, h, 0, h, h, h);
      f.addColorStop(0, 'rgb(255 255 255 / 1)'); f.addColorStop(core, 'rgb(255 255 255 / .9)'); f.addColorStop(1, 'rgb(255 255 255 / 0)');
      g.fillStyle = f; g.fillRect(0, 0, size, size); }
    return c;
  }

  function scanEdges(image, width, height) {
    const top = new Float32Array(width).fill(-1), bottom = new Float32Array(width).fill(-1);
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const g = c.getContext('2d', { willReadFrequently: true }); if (!g) return null;
    g.drawImage(image, 0, 0, width, height);
    let data; try { data = g.getImageData(0, 0, width, height).data; } catch { return null; }
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) if ((data[(y * width + x) * 4 + 3] || 0) > 110) { top[x] = y; break; }
      for (let y = height - 1; y >= 0; y--) if ((data[(y * width + x) * 4 + 3] || 0) > 110) { bottom[x] = y; break; }
    }
    return { top, bottom };
  }

  function splitHat(image, tail) {
    const w = image.naturalWidth, h = image.naturalHeight;
    const body = document.createElement('canvas'); body.width = w; body.height = h;
    const bg = body.getContext('2d'); if (!bg) return null;
    bg.drawImage(image, 0, 0, w, h);
    if (!tail || tail.length < 3) return { body, tail: null, pivotX: 0, pivotY: 0 };
    const a = tail[0], b = tail[1];
    const ax = a[0] * w, ay = a[1] * h, bx = b[0] * w, by = b[1] * h;
    const len = Math.max(1, Math.hypot(bx - ax, by - ay));
    let nx = -(by - ay) / len, ny = (bx - ax) / len;
    const far = tail[Math.floor(tail.length / 2)];
    if ((far[0] * w - ax) * nx + (far[1] * h - ay) * ny < 0) { nx = -nx; ny = -ny; }
    const inset = w * 0.03;
    const trace = (g, shift) => { g.beginPath(); tail.forEach((p, i) => { const m = i < 2 ? shift : 0;
      const x = p[0] * w + nx * m, y = p[1] * h + ny * m; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
    bg.globalCompositeOperation = 'destination-out'; bg.fillStyle = '#000'; trace(bg, inset); bg.fill();
    const swing = document.createElement('canvas'); swing.width = w; swing.height = h;
    const sg = swing.getContext('2d'); if (!sg) return { body, tail: null, pivotX: 0, pivotY: 0 };
    sg.fillStyle = '#000'; sg.shadowColor = '#000'; sg.shadowBlur = w * 0.008; trace(sg, 0); sg.fill(); sg.shadowBlur = 0;
    sg.globalCompositeOperation = 'source-in'; sg.drawImage(image, 0, 0, w, h);
    return { body, tail: swing, pivotX: (ax + bx) / 2 / w, pivotY: (ay + by) / 2 / h };
  }

  function mount(root, opts) {
    const o = Object.assign({
      alt: 'Logo wearing a Santa hat', logoSize: 0.4, logoMaxWidth: 0.56, logoX: 0.5, logoBase: 0.78, depth: 0,
      hatRotate: 6, hatAnchor: [0.372, 0.985], hatTail: false, autoPlay: true, delay: 0.2, speed: 1,
      snow: 1, wind: 12, interactive: true, glint: true, fadeIn: true, actionLabel: 'Toss the hat',
    }, opts);
    if (!document.getElementById('shl-style')) { const s = document.createElement('style'); s.id = 'shl-style'; s.textContent = STYLE; document.head.appendChild(s); }
    root.classList.add('shl-root');
    const canvas = document.createElement('canvas'); canvas.className = 'shl-canvas';
    canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', o.alt); root.appendChild(canvas);
    let hit = null;
    if (o.interactive) {
      hit = document.createElement('button'); hit.type = 'button'; hit.className = 'shl-hit'; hit.setAttribute('aria-label', o.actionLabel);
      root.appendChild(hit);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dot = softDot(48, 0.3), haze = softDot(64, 0.04);
    const image = new Image(), hatImage = new Image();
    const anchorX = o.hatAnchor[0], anchorY = o.hatAnchor[1];
    let parts = null, logoReady = false, hatReady = false;
    let W = 1, H = 1, dpr = 1, lx = 0, ly = 0, lw = 1, lh = 1, u = 1, hw = 1, hh = 1, restX = 0, restY = 0;
    let flakes = [], dust = [], time = 0, last = 0, frame = 0, visible = true, disposed = false;
    let playAt = -1, landAt = -1, landPower = 1, landed = false, tipAt = -1, tossAt = -1, glintAt = -1, phi = 0, phiV = 0;
    const ready = () => logoReady && hatReady;

    const seedFlakes = () => {
      flakes = []; if (!o.snow) return;
      const scale = clamp(H / 900, 0.62, 1.35);
      const count = Math.round(clamp((W * H) / 7600, 40, 260) * o.snow);
      for (let i = 0; i < count; i++) {
        const pick = hash(i * 3.17 + 1), z = pick < 0.44 ? 0 : pick < 0.82 ? 1 : 2, a = hash(i * 5.3 + 2), b = hash(i * 7.9 + 3);
        flakes.push({ x: hash(i * 11.1 + 4) * W, y: hash(i * 13.7 + 5) * H, z,
          r: (z === 0 ? 0.8 + a * 0.9 : z === 1 ? 1.5 + a * 1.4 : 4 + a * 4.6) * scale,
          vy: (z === 0 ? 17 + b * 13 : z === 1 ? 40 + b * 30 : 92 + b * 56) * scale,
          sway: (z === 2 ? 16 : 9) + a * 12, phase: b * TAU, rate: 0.45 + a * 0.8,
          alpha: z === 0 ? 0.26 + b * 0.3 : z === 1 ? 0.64 + b * 0.34 : 0.1 + b * 0.16 });
      }
    };

    const layout = () => {
      const rect = root.getBoundingClientRect();
      W = Math.max(1, rect.width); H = Math.max(1, rect.height);
      dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      seedFlakes();
      if (!ready()) return;
      const ratio = image.naturalWidth / Math.max(1, image.naturalHeight);
      lh = Math.max(24, Math.min(H * o.logoSize, (W * o.logoMaxWidth) / ratio)); lw = lh * ratio;
      lx = Math.round(W * o.logoX - lw / 2); ly = Math.round(H * o.logoBase - lh); u = lh / 320;
      const cols = Math.max(8, Math.round(lw)), rows = Math.max(8, Math.round(lh));
      const edges = scanEdges(image, cols, rows);
      let ledgeA = 0, ledgeB = cols - 1, ledgeY = 0;
      if (edges) {
        let best = Infinity; for (let i = 0; i < cols; i++) { const y = edges.top[i]; if (y >= 0 && y < best) best = y; }
        let start = -1, width = 0;
        for (let i = 0; i <= cols; i++) {
          const y = i < cols ? edges.top[i] : -1, on = y >= 0 && y - best <= rows * 0.035;
          if (on && start < 0) start = i;
          if (!on && start >= 0) { if (i - start > width) { width = i - start; ledgeA = start; ledgeB = i - 1; } start = -1; }
        }
        ledgeY = best === Infinity ? 0 : best;
      }
      const span = (ledgeB - ledgeA + 1) / cols;
      hw = lw * (o.hatWidth != null ? o.hatWidth : clamp(span * 1.25, 0.3, 0.92));
      hh = (hw * hatImage.naturalHeight) / Math.max(1, hatImage.naturalWidth);
      restX = lx + lw * (o.hatX != null ? o.hatX : (ledgeA + ledgeB + 1) / 2 / cols);
      restY = ly + lh * (o.hatY != null ? o.hatY : ledgeY / rows + o.depth + 0.006);
      if (hit) {
        const left = Math.min(lx, restX - hw * anchorX), right = Math.max(lx + lw, restX + hw * (1 - anchorX));
        hit.style.left = left + 'px'; hit.style.top = (restY - hh) + 'px';
        hit.style.width = (right - left) + 'px'; hit.style.height = (ly + lh - restY + hh) + 'px';
      }
    };

    const puff = (x, y, vx, vy, size, life) => { if (dust.length < 500) dust.push({ x, y, vx, vy, r: size, life, age: 0, alpha: 0.5 + Math.random() * 0.45 }); };
    const impact = power => {
      landAt = time; landPower = power; phiV += 3.1 * power;
      const half = hw * anchorX, count = Math.round(54 * power);
      for (let i = 0; i < count; i++) {
        const side = i % 2 ? 1 : -1, along = 0.25 + Math.random() * 0.8;
        puff(restX + side * half * along, restY - Math.random() * 6 * u, side * (22 + Math.random() * 104) * u * power,
          -(10 + Math.random() * 78) * u * power, (0.32 + Math.random() * 0.62) * u, 0.7 + Math.random());
      }
      if (!landed) { landed = true; o.onLand && o.onLand(); }
    };
    const replay = () => { playAt = time + 0.02; landAt = -1; landed = false; tipAt = -1; tossAt = -1; glintAt = playAt + 0.22; phi = 0; phiV = 0; start(); };
    const tip = () => { if (landAt < 0 || tossAt >= 0 || time - landAt < 0.5) return; tipAt = time; phiV -= 2.6; start(); };
    const toss = () => { if (landAt < 0 || tossAt >= 0 || time - landAt < 0.35) return; tossAt = time; tipAt = -1; phiV -= 1.6; start(); };

    const settle = () => {
      const s = time - landAt;
      if (landAt < 0 || s < 0) return { y: 0, rot: 0, sx: 1, sy: 1, dip: 0 };
      const k = landPower, squash = Math.exp(-10 * s) * Math.cos(24 * s) * k;
      return { y: -4.5 * u * k * Math.exp(-7.5 * s) * Math.abs(Math.sin(13 * s)), rot: 0.085 * k * Math.exp(-4.4 * s) * Math.sin(12.5 * s + 0.5),
        sx: 1 + 0.055 * squash, sy: 1 - 0.1 * squash, dip: 4.2 * u * k * Math.exp(-9 * s) * Math.sin(19 * s) };
    };

    const pose = () => {
      const rest = (o.hatRotate * Math.PI) / 180;
      if (reduce) return { show: true, x: restX, y: restY, rot: rest, sx: 1, sy: 1, dip: 0, air: 0 };
      if (playAt < 0) return { show: false, x: restX, y: restY, rot: rest, sx: 1, sy: 1, dip: 0, air: 1 };
      const t = time - (playAt + DROP), fromY = -(restY + hh * 1.15);
      if (t < 0) return { show: false, x: restX, y: restY, rot: rest, sx: 1, sy: 1, dip: 0, air: 1 };
      if (t < FALL) {
        const fall = 1 - (t / FALL) ** 1.85;
        return { show: true, x: restX - 10 * u * fall, y: restY + fromY * fall, rot: rest - 0.24 * fall, sx: 1 - 0.03 * (1 - fall), sy: 1 + 0.05 * (1 - fall), dip: 0, air: fall };
      }
      const s = settle();
      let x = restX, y = restY + s.y, rot = rest + s.rot, air = 0;
      if (tipAt >= 0) {
        const q = time - tipAt;
        if (q > 1.7) tipAt = -1;
        else { rot += -0.23 * Math.exp(-3 * q) * Math.sin(6.6 * q); y += -5 * u * Math.exp(-3.2 * q) * Math.sin(Math.min(Math.PI, 6.6 * q)); }
      }
      if (tossAt >= 0) {
        const p = (time - tossAt) / TOSS;
        if (p >= 1) { tossAt = -1; impact(0.62); }
        else { const arc = 4 * p * (1 - p), turn = p * p * (3 - 2 * p);
          y = restY - hh * 0.46 * arc; x = restX + 10 * u * arc; rot = rest - TAU * turn; air = arc; }
      }
      return { show: true, x, y, rot, sx: s.sx, sy: s.sy, dip: s.dip, air };
    };

    const step = dt => {
      if (playAt >= 0 && landAt < 0 && time - (playAt + DROP) >= FALL) impact(1);
      const falling = playAt >= 0 && landAt < 0 && time - (playAt + DROP) >= 0;
      const stiff = 10.5, target = falling ? -0.24 : tossAt >= 0 ? -0.2 : 0;
      const idle = landAt >= 0 && tossAt < 0 ? 2.1 * Math.sin(time * 1.6) + 1.1 * Math.sin(time * 2.9 + 1) : 0;
      phiV += (-stiff * stiff * (phi - target) - 2 * 0.15 * stiff * phiV + idle) * dt; phi += phiV * dt;
      if (phi > 0.085) { phi = 0.085; phiV = -Math.abs(phiV) * 0.38; }
      if (phi < -0.5) { phi = -0.5; phiV = Math.abs(phiV) * 0.3; }
      for (const f of flakes) {
        f.phase += f.rate * dt; f.y += f.vy * dt; f.x += (o.wind * (0.5 + f.z * 0.45) + Math.sin(f.phase) * f.sway * 0.55) * dt;
        if (f.y > H + 14) { f.y = -12 - Math.random() * 20; f.x = Math.random() * W; }
        if (f.x > W + 14) f.x -= W + 28; if (f.x < -14) f.x += W + 28;
      }
      for (let i = dust.length - 1; i >= 0; i--) {
        const p = dust[i]; p.age += dt; p.vy += 300 * u * dt; p.vx *= 1 - 1.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.age > p.life) dust.splice(i, 1);
      }
    };

    const drawFlakes = z => {
      for (const f of flakes) { if (f.z !== z) continue; ctx.globalAlpha = f.alpha;
        const s = f.r * (z === 2 ? 1.6 : 1.3); ctx.drawImage(z === 2 ? haze : dot, f.x - s, f.y - s, s * 2, s * 2); }
      ctx.globalAlpha = 1;
    };
    const drawHat = (st, part, swing) => {
      const px = hw * anchorX, py = hh * anchorY;
      ctx.save(); ctx.translate(st.x, st.y + st.dip); ctx.rotate(st.rot); ctx.scale(st.sx, st.sy);
      if (swing !== 0 && parts) { const qx = hw * parts.pivotX - px, qy = hh * parts.pivotY - py;
        ctx.translate(qx, qy); ctx.rotate(swing); ctx.translate(-qx, -qy); }
      ctx.drawImage(part, -px, -py, hw, hh); ctx.restore();
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.clearRect(0, 0, W, H);
      if (!ready() || !parts) { drawFlakes(0); drawFlakes(1); drawFlakes(2); return; }
      const st = pose();
      const since = reduce || !o.fadeIn ? 9 : playAt < 0 ? -1 : time - playAt;
      const appear = since < 0 ? 0 : clamp(since / 0.55, 0, 1);
      const grow = since < 0 ? 0 : 1 - (1 - clamp(since / 1.05, 0, 1)) ** 4;
      const scale = 0.93 + 0.07 * grow, rise = (1 - grow) * 12 * u, cx = lx + lw / 2, foot = ly + lh;
      if (appear > 0) {
        ctx.save(); ctx.translate(cx, foot + st.dip + rise); ctx.scale(scale, scale); ctx.translate(-cx, -foot);
        ctx.globalAlpha = appear; ctx.drawImage(image, lx, ly, lw, lh); ctx.globalAlpha = 1; ctx.restore();
        ctx.globalCompositeOperation = 'source-atop';
        if (st.show) { // the hat's shadow, clipped to the logo
          const near = 1 - clamp(st.air, 0, 1);
          ctx.save(); ctx.shadowColor = `rgb(0 6 64 / ${(0.22 + 0.5 * near).toFixed(3)})`;
          ctx.shadowBlur = (9 + 16 * (1 - near)) * u * dpr; ctx.shadowOffsetX = 20000; ctx.shadowOffsetY = (6 + 18 * (1 - near)) * u * dpr;
          ctx.translate(-20000 / dpr, 0); drawHat(Object.assign({}, st, { y: restY + (st.y - restY) * 0.25 }), parts.body, 0); ctx.restore();
        }
        if (o.glint && !reduce && glintAt >= 0) {
          const t = (time - glintAt) / 1.2;
          if (t >= 0 && t <= 1) {
            const p = -0.35 + 1.7 * (t * t * (3 - 2 * t)), gx = lx + lw * p, gy = ly + lh * 0.5, band = lw * 0.2;
            const sweep = ctx.createLinearGradient(gx - band * 0.86, gy - band * 0.5, gx + band * 0.86, gy + band * 0.5);
            sweep.addColorStop(0, 'rgb(255 255 255 / 0)'); sweep.addColorStop(0.5, 'rgb(255 255 255 / .3)'); sweep.addColorStop(1, 'rgb(255 255 255 / 0)');
            ctx.fillStyle = sweep; ctx.fillRect(lx - 4, ly - 4, lw + 8, lh + 8);
          } else if (t > 1) glintAt = time + 5.2;
        }
      }
      ctx.globalCompositeOperation = 'destination-over'; drawFlakes(0); ctx.globalCompositeOperation = 'source-over';
      if (st.show) { drawHat(st, parts.body, 0); if (parts.tail) drawHat(st, parts.tail, reduce ? 0 : phi); }
      drawFlakes(1);
      for (const p of dust) { const fade = clamp(1 - p.age / p.life, 0, 1); ctx.globalAlpha = p.alpha * fade ** 0.8;
        const s = p.r * 2.6; ctx.drawImage(dot, p.x - s, p.y - s, s * 2, s * 2); }
      ctx.globalAlpha = 1; drawFlakes(2);
    };

    const tick = now => {
      frame = 0; if (disposed) return;
      const dt = clamp((now - last) / 1000, 0, 0.05) * o.speed; last = now; time += dt;
      step(dt); draw(); if (visible) frame = requestAnimationFrame(tick);
    };
    function start() {
      if (reduce) { draw(); return; }
      if (!frame && visible && !disposed) { last = performance.now(); frame = requestAnimationFrame(tick); }
    }
    const begin = () => {
      if (!ready()) return;
      parts = splitHat(hatImage, o.hatTail); layout();
      if (o.autoPlay && playAt < 0) { playAt = time + o.delay; glintAt = playAt + 0.22; }
      o.onReady && o.onReady(); start();
    };

    const ro = new ResizeObserver(() => { layout(); start(); }); ro.observe(root);
    const io = new IntersectionObserver(es => { visible = es.some(e => e.isIntersecting); if (visible) start(); }); io.observe(root);
    const onVis = () => { visible = document.visibilityState !== 'hidden'; if (visible) start(); };
    document.addEventListener('visibilitychange', onVis);
    if (hit) {
      hit.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') tip(); });
      hit.addEventListener('click', () => { o.onUser && o.onUser(); toss(); });
    }
    image.onload = () => { logoReady = true; begin(); };
    hatImage.onload = () => { hatReady = true; begin(); };
    image.src = o.src; hatImage.src = o.hat;
    layout(); start();

    return { replay, tip, toss, destroy() {
      disposed = true; if (frame) cancelAnimationFrame(frame); ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis); canvas.remove(); hit && hit.remove();
    } };
  }
  window.SantaHatLogo = { mount };
})();
