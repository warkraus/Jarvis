// orb.js — Le noyau de Jarvis : une sphère de particules en 3D qui montre ce qu'il fait.
// Veille : elle respire doucement. Écoute : elle s'ouvre et des ondes partent. Réflexion : elle tourbillonne en orange.
// Parole : sa surface vibre au rythme des mots. Musique (jeux) : elle pulse en rose.
(() => {
  'use strict';
  const cv = document.getElementById('orb');
  if (!cv || !cv.getContext) return;
  const ctx = cv.getContext('2d');

  // Points répartis régulièrement sur la sphère (spirale de Fibonacci).
  const N = 340, pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
    const sx = (Math.random() - 0.5) * 6, sy = (Math.random() - 0.5) * 6, sz = (Math.random() - 0.5) * 6; // position de départ (assemblage)
    pts.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, ph: Math.random() * Math.PI * 2, sx, sy, sz });
  }

  const LOOK = {
    idle:      { col: [57, 240, 166], spin: 0.22, size: 0.80, wave: 0.03, glow: 0.18 },
    listening: { col: [140, 255, 214], spin: 0.45, size: 0.90, wave: 0.07, glow: 0.42 },
    thinking:  { col: [255, 176, 46], spin: 1.7, size: 0.84, wave: 0.05, glow: 0.32 },
    speaking:  { col: [57, 240, 166], spin: 0.55, size: 0.88, wave: 0.10, glow: 0.38 },
    music:     { col: [255, 92, 196], spin: 0.9, size: 0.86, wave: 0.12, glow: 0.40 },
  };
  const cur = { col: [57, 240, 166], spin: 0.22, size: 0.8, wave: 0.03, glow: 0.18 };
  let rot = 0, W = 0, H = 0, last = 0, bornAt = 0, rings = [], lastRing = 0;
  const lerp = (a, b, k) => a + (b - a) * k;

  function fit() {
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(64, Math.round(r.width * dpr)), h = Math.max(64, Math.round(r.height * dpr));
    if (w !== W || h !== H) { W = cv.width = w; H = cv.height = h; }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    fit();
    const body = document.body;
    const on = body.classList.contains('on');
    if (on && !bornAt) bornAt = now;
    const st = body.dataset.state || 'idle';
    const L = LOOK[st] || LOOK.idle;
    const k = 1 - Math.pow(0.002, dt); // lissage indépendant de la fréquence d'affichage
    for (let i = 0; i < 3; i++) cur.col[i] = lerp(cur.col[i], L.col[i], k);
    cur.spin = lerp(cur.spin, L.spin, k);
    cur.size = lerp(cur.size, L.size, k);
    cur.wave = lerp(cur.wave, L.wave, k);
    cur.glow = lerp(cur.glow, L.glow, k);
    const lvl = Math.min(1, window.JarvisLevel || 0);
    const t = now / 1000;
    rot += cur.spin * dt;

    // Assemblage au démarrage : les particules convergent vers la sphère.
    const born = bornAt ? Math.min(1, (now - bornAt) / 1400) : 0;
    const e = 1 - Math.pow(1 - born, 3);

    const cx = W / 2, cy = H / 2;
    const breathe = 1 + Math.sin(t * 1.3) * 0.015;
    const R = Math.min(W, H) * 0.46 * cur.size * breathe * (1 + lvl * 0.10);
    ctx.clearRect(0, 0, W, H);

    // Halo intérieur
    const [r0, g0, b0] = cur.col.map(Math.round);
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.5);
    glow.addColorStop(0, `rgba(${r0},${g0},${b0},${(cur.glow + lvl * 0.25) * e})`);
    glow.addColorStop(0.55, `rgba(${r0},${g0},${b0},${0.06 * e})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Ondes d'écoute
    if (st === 'listening' && now - lastRing > 700) { rings.push(now); lastRing = now; }
    rings = rings.filter((r) => now - r < 1600);
    ctx.lineWidth = Math.max(1, W / 220);
    for (const r of rings) {
      const p = (now - r) / 1600;
      ctx.strokeStyle = `rgba(${r0},${g0},${b0},${(1 - p) * 0.5})`;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(W, H) * 0.49 * Math.min(1, 0.78 + p * 0.25), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Particules (projection en perspective, les plus proches plus grosses et plus lumineuses)
    ctx.globalCompositeOperation = 'lighter';
    const cosR = Math.cos(rot), sinR = Math.sin(rot), tilt = 0.42, cosT = Math.cos(tilt), sinT = Math.sin(tilt);
    const swirl = st === 'thinking' ? 0.6 : 0;
    const buckets = [[], [], [], [], []];
    for (const p of pts) {
      const amp = cur.wave + lvl * 0.16;
      const d = 1 + amp * Math.sin(p.y * 6 + t * 5 + p.ph) * (st === 'idle' ? 0.6 : 1);
      let x = p.x * d, y = p.y * d, z = p.z * d;
      if (swirl) { const a = swirl * Math.sin(t * 2 + p.y * 3); const c = Math.cos(a), s = Math.sin(a); const nx = x * c - z * s; z = x * s + z * c; x = nx; }
      // rotation autour de l'axe vertical, puis inclinaison
      let X = x * cosR - z * sinR, Z = x * sinR + z * cosR, Y = y;
      const Y2 = Y * cosT - Z * sinT, Z2 = Y * sinT + Z * cosT;
      X = lerp(p.sx, X, e); const Yf = lerp(p.sy, Y2, e), Zf = lerp(p.sz, Z2, e);
      const persp = 1.9 / (2.6 - Zf);
      const px = cx + X * R * persp, py = cy + Yf * R * persp;
      const depth = Math.max(0, Math.min(4, Math.floor((Zf + 1) * 2.5)));
      buckets[depth].push(px, py, persp);
    }
    const unit = Math.max(1, W / 120);
    for (let bkt = 0; bkt < 5; bkt++) {
      const a = (0.16 + bkt * 0.19) * e;
      ctx.fillStyle = `rgba(${Math.round(lerp(r0, 255, bkt * 0.06))},${Math.round(lerp(g0, 255, bkt * 0.06))},${Math.round(lerp(b0, 255, bkt * 0.06))},${a})`;
      const arr = buckets[bkt];
      for (let i = 0; i < arr.length; i += 3) {
        const s = unit * (0.55 + bkt * 0.22) * arr[i + 2];
        ctx.fillRect(arr[i] - s / 2, arr[i + 1] - s / 2, s, s);
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    // Anneau extérieur fin
    ctx.strokeStyle = `rgba(${r0},${g0},${b0},${(0.22 + lvl * 0.4) * e})`;
    ctx.lineWidth = Math.max(1, W / 160);
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.16, 0, Math.PI * 2);
    ctx.stroke();
  }
  requestAnimationFrame(frame);
})();
