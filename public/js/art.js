/* Era Siege — original vector art drawn with canvas shapes.
 * All draw functions work in logical units with the origin at the feet / ground,
 * facing +x. The caller translates, scales and mirrors for side 1. */
(function () {
  'use strict';
  const TEAM = ['#3aa0ff', '#ff4d4d'];
  const TEAM_DARK = ['#1f5f9e', '#9e2626'];
  const PAL = [
    { name: 'Stone Age', sky: ['#ff9a5a', '#ffd9a0'], far: '#b0684a', mid: '#7f8f3a', near: '#5f6e2b', ground: '#6e4f2c', top: '#957040', accent: '#ff6a2a', cloud: 'rgba(255,240,220,0.55)', ui: '#e08a3c' },
    { name: 'Medieval', sky: ['#5aa9e6', '#d8efff'], far: '#7d9bb8', mid: '#4f8a3c', near: '#3d6e2e', ground: '#4f6b28', top: '#6f9a36', accent: '#e7c34a', cloud: 'rgba(255,255,255,0.8)', ui: '#5aa9e6' },
    { name: 'Renaissance', sky: ['#6b4f9e', '#ffb37a'], far: '#8a6a9a', mid: '#a7844f', near: '#86683c', ground: '#8d6f40', top: '#b8955a', accent: '#d8a040', cloud: 'rgba(255,215,190,0.6)', ui: '#c98a4a' },
    { name: 'Modern', sky: ['#6e7a88', '#c6ccd3'], far: '#59626e', mid: '#4b5348', near: '#3d443a', ground: '#47463f', top: '#64625a', accent: '#b9c26a', cloud: 'rgba(220,225,230,0.7)', ui: '#8fa36b' },
    { name: 'Future', sky: ['#07071f', '#3a1a5c'], far: '#251a52', mid: '#1b2448', near: '#131a36', ground: '#15152b', top: '#2fe0ff', accent: '#ff3df0', cloud: 'rgba(120,80,200,0.25)', ui: '#9a5cff' },
  ];

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function seeded(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function line(ctx, x1, y1, x2, y2, w, c) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function circ(ctx, x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }

  // ---------------- backgrounds ----------------
  const bgCache = new Map();
  function hills(ctx, W, baseY, amp, freq, color, seed, jag) {
    const R = seeded(seed);
    const ph = R() * 10, ph2 = R() * 10;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, baseY + 400);
    for (let x = 0; x <= W; x += 8) {
      let y = baseY - amp * (0.5 + 0.35 * Math.sin(x * freq + ph) + 0.15 * Math.sin(x * freq * 2.7 + ph2));
      if (jag) y -= Math.abs(Math.sin(x * freq * 6 + ph)) * amp * 0.25;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, baseY + 400); ctx.closePath(); ctx.fill();
  }
  function buildBackground(age, W, H, gy, s) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const P = PAL[age];
    const g = ctx.createLinearGradient(0, 0, 0, gy);
    g.addColorStop(0, P.sky[0]); g.addColorStop(1, P.sky[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, gy + 2);
    const R = seeded(77 + age);
    if (age === 0) { // sun + volcano
      circ(ctx, W * 0.78, gy * 0.35, 48 * s, 'rgba(255,240,180,0.9)');
      ctx.fillStyle = '#8a4a36';
      ctx.beginPath(); ctx.moveTo(W * 0.15, gy - 40 * s); ctx.lineTo(W * 0.3, gy - 260 * s); ctx.lineTo(W * 0.34, gy - 260 * s); ctx.lineTo(W * 0.5, gy - 40 * s); ctx.fill();
      ctx.fillStyle = '#ff7a30'; ctx.beginPath(); ctx.moveTo(W * 0.3, gy - 260 * s); ctx.lineTo(W * 0.34, gy - 260 * s); ctx.lineTo(W * 0.33, gy - 225 * s); ctx.lineTo(W * 0.315, gy - 240 * s); ctx.fill();
    } else if (age === 1) {
      circ(ctx, W * 0.2, gy * 0.3, 38 * s, 'rgba(255,255,220,0.95)');
    } else if (age === 2) {
      circ(ctx, W * 0.5, gy * 0.92, 90 * s, 'rgba(255,200,120,0.85)');
    } else if (age === 4) {
      for (let i = 0; i < 160; i++) circ(ctx, R() * W, R() * gy * 0.8, R() * 1.4 * s + 0.4, `rgba(255,255,255,${0.3 + R() * 0.7})`);
      circ(ctx, W * 0.82, gy * 0.25, 60 * s, '#3b2a7a'); circ(ctx, W * 0.84, gy * 0.23, 52 * s, '#5a3fa8');
      ctx.strokeStyle = 'rgba(255,61,240,0.5)'; ctx.lineWidth = 3 * s; ctx.beginPath(); ctx.ellipse(W * 0.82, gy * 0.25, 95 * s, 18 * s, -0.2, 0, Math.PI * 2); ctx.stroke();
    }
    // far layer
    if (age === 3 || age === 4) { // skyline
      ctx.fillStyle = P.far;
      let x = 0;
      while (x < W) {
        const bw = (30 + R() * 60) * s, bh = (60 + R() * 170) * s;
        ctx.fillRect(x, gy - 30 * s - bh, bw, bh + 40 * s);
        if (age === 4) {
          ctx.fillStyle = R() < 0.5 ? 'rgba(47,224,255,0.7)' : 'rgba(255,61,240,0.6)';
          for (let wy = gy - 30 * s - bh + 8 * s; wy < gy - 40 * s; wy += 12 * s) for (let wx = x + 5 * s; wx < x + bw - 6 * s; wx += 10 * s) if (R() < 0.35) ctx.fillRect(wx, wy, 4 * s, 5 * s);
          ctx.fillStyle = P.far;
        } else {
          ctx.fillStyle = 'rgba(255,230,150,0.35)';
          for (let wy = gy - 30 * s - bh + 8 * s; wy < gy - 40 * s; wy += 14 * s) for (let wx = x + 5 * s; wx < x + bw - 6 * s; wx += 11 * s) if (R() < 0.2) ctx.fillRect(wx, wy, 4 * s, 6 * s);
          ctx.fillStyle = P.far;
        }
        x += bw + R() * 12 * s;
      }
    } else hills(ctx, W, gy - 60 * s, 170 * s, 0.004 / s, P.far, 3 + age, age === 1);
    hills(ctx, W, gy - 15 * s, 90 * s, 0.007 / s, P.mid, 9 + age);
    // decor on the mid layer
    if (age === 1) { // distant castles
      for (const fx of [0.38, 0.66]) { const x = W * fx, y = gy - 80 * s; ctx.fillStyle = '#6d7f8e'; ctx.fillRect(x, y - 40 * s, 30 * s, 50 * s); ctx.fillRect(x - 10 * s, y - 25 * s, 50 * s, 35 * s); for (let i = 0; i < 4; i++) ctx.fillRect(x - 10 * s + i * 14 * s, y - 31 * s, 8 * s, 7 * s); }
    } else if (age === 2) { // windmills
      for (const fx of [0.3, 0.7]) { const x = W * fx, y = gy - 40 * s; ctx.fillStyle = '#e8d8b8'; ctx.beginPath(); ctx.moveTo(x - 10 * s, y + 20 * s); ctx.lineTo(x - 6 * s, y - 40 * s); ctx.lineTo(x + 6 * s, y - 40 * s); ctx.lineTo(x + 10 * s, y + 20 * s); ctx.fill(); ctx.strokeStyle = '#6a4a2a'; ctx.lineWidth = 3 * s; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; ctx.beginPath(); ctx.moveTo(x, y - 40 * s); ctx.lineTo(x + Math.cos(a) * 34 * s, y - 40 * s + Math.sin(a) * 34 * s); ctx.stroke(); } }
    } else if (age === 0) { // palm-ish trees
      for (let i = 0; i < 6; i++) { const x = R() * W, y = gy - 10 * s; line(ctx, x, y, x + 6 * s, y - 50 * s, 4 * s, '#5a3a20'); for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.6; line(ctx, x + 6 * s, y - 50 * s, x + 6 * s + Math.cos(a) * 22 * s, y - 50 * s + Math.sin(a) * 14 * s + 8 * s, 4 * s, '#4f7a2a'); } }
    } else if (age === 3) { // fences / poles
      for (let x = 0; x < W; x += 70 * s) line(ctx, x, gy - 2 * s, x, gy - 28 * s, 2 * s, '#3a3a34');
      line(ctx, 0, gy - 24 * s, W, gy - 24 * s, 1 * s, '#3a3a34');
    }
    hills(ctx, W, gy + 6 * s, 28 * s, 0.012 / s, P.near, 21 + age);
    // ground
    ctx.fillStyle = P.ground; ctx.fillRect(0, gy, W, H - gy);
    ctx.fillStyle = P.top; ctx.fillRect(0, gy, W, Math.max(3, 6 * s));
    if (age === 4) { ctx.fillStyle = 'rgba(47,224,255,0.15)'; for (let x = 0; x < W; x += 40 * s) ctx.fillRect(x, gy + 6 * s, 1.5 * s, H - gy); }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let i = 0; i < 260; i++) ctx.fillRect(R() * W, gy + 8 * s + R() * (H - gy), (2 + R() * 4) * s, (1 + R() * 2) * s);
    return c;
  }
  function background(ctx, age, W, H, gy, s, t) {
    const key = age + ':' + W + ':' + H + ':' + Math.round(gy);
    let c = bgCache.get(key);
    if (!c) { if (bgCache.size > 8) bgCache.clear(); c = buildBackground(age, W, H, gy, s); bgCache.set(key, c); }
    ctx.drawImage(c, 0, 0);
    // drifting clouds / animated bits
    const P = PAL[age];
    ctx.fillStyle = P.cloud;
    for (let i = 0; i < 5; i++) {
      const x = ((i * 397 + t * (6 + i * 2) * s) % (W + 300 * s)) - 150 * s;
      const y = gy * (0.12 + 0.11 * i);
      ctx.beginPath(); ctx.ellipse(x, y, 60 * s, 14 * s, 0, 0, Math.PI * 2); ctx.ellipse(x + 30 * s, y - 8 * s, 34 * s, 12 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (age === 0) { // volcano smoke
      for (let i = 0; i < 6; i++) { const k = (t * 0.15 + i / 6) % 1; circ(ctx, W * 0.32 + k * 40 * s, gy - 260 * s - k * 120 * s, (8 + k * 26) * s, `rgba(80,60,60,${0.35 * (1 - k)})`); }
    }
  }

  // ---------------- people ----------------
  function person(ctx, o) {
    const ph = o.phase || 0, walk = o.walking ? 1 : 0;
    const a1 = Math.sin(ph) * 0.55 * walk, a2 = -a1;
    const legC = o.legs || '#3a2a1a';
    ctx.lineCap = 'round';
    line(ctx, 0, -16, Math.sin(a2) * 15, -16 + Math.cos(a2) * 15, 4, shade(legC, -20));
    // back arm
    line(ctx, -1, -28, -4 + Math.sin(-a1) * 4, -19, 3, shade(o.body, -25));
    line(ctx, 0, -16, Math.sin(a1) * 15, -16 + Math.cos(a1) * 15, 4, legC);
    // torso
    ctx.fillStyle = o.body; rr(ctx, -5.5, -32, 11, 17, 3); ctx.fill();
    if (o.team) { ctx.fillStyle = o.team; ctx.fillRect(-5.5, -19, 11, 2.5); }
    // head
    circ(ctx, 1, -37, 5, o.skin || '#e0b08a');
    circ(ctx, 3.6, -38, 0.9, '#1a1a1a');
    if (o.head) o.head(ctx);
    // front arm + weapon
    const atk = o.atk || 0;
    const ang = (o.armRest != null ? o.armRest : 0.5) - Math.sin(atk * Math.PI) * (o.swing != null ? o.swing : 1.6);
    const hx = 1 + Math.cos(ang) * 10, hy = -28 + Math.sin(ang) * 10;
    if (o.weapon) o.weapon(ctx, hx, hy, ang, atk);
    line(ctx, 1, -28, hx, hy, 3.2, shade(o.body, 10));
    circ(ctx, hx, hy, 2, o.skin || '#e0b08a');
    if (o.front) o.front(ctx);
  }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt)), g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt)), b = Math.max(0, Math.min(255, (n & 255) + amt));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function rotStick(ctx, x, y, ang, len, w, c, fn) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    if (fn) fn(ctx); else { ctx.fillStyle = c; ctx.fillRect(0, -w / 2, len, w); }
    ctx.restore();
  }

  const W_ = {
    club: (ctx, x, y, ang) => rotStick(ctx, x, y, ang - 1.9, 0, 0, 0, c => { c.fillStyle = '#6b4423'; c.fillRect(-2, -2, 15, 4); circ(c, 14, 0, 4.2, '#7a5030'); }),
    sling: (ctx, x, y, ang, atk) => { ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = 1.2; const a = ang - 2 - atk * 4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9); ctx.stroke(); circ(ctx, x + Math.cos(a) * 9, y + Math.sin(a) * 9, 2.2, '#888'); },
    sword: (ctx, x, y, ang) => rotStick(ctx, x, y, ang - 1.6, 0, 0, 0, c => { c.fillStyle = '#5a3a1a'; c.fillRect(-3, -1.2, 4, 2.4); c.fillStyle = '#c9a43a'; c.fillRect(1, -3, 1.6, 6); c.fillStyle = '#d8dde3'; c.beginPath(); c.moveTo(2.6, -1.4); c.lineTo(16, -0.8); c.lineTo(18, 0); c.lineTo(16, 0.8); c.lineTo(2.6, 1.4); c.fill(); }),
    bow: (ctx, x, y, ang, atk) => { ctx.strokeStyle = '#7a4a1e'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x - 2, y, 10, -1.2, 1.2); ctx.stroke(); ctx.strokeStyle = '#ddd'; ctx.lineWidth = 0.7; const pull = Math.sin(atk * Math.PI) * 5; ctx.beginPath(); ctx.moveTo(x + 1.6, y - 9.3); ctx.lineTo(x - 2 - pull, y); ctx.lineTo(x + 1.6, y + 9.3); ctx.stroke(); if (atk > 0 && atk < 0.6) line(ctx, x - 2 - pull, y, x + 12, y, 1, '#c8b080'); },
    pike: (ctx, x, y) => { line(ctx, x - 14, y + 2, x + 30, y - 4, 2, '#7a5a30'); ctx.fillStyle = '#cfd4da'; ctx.beginPath(); ctx.moveTo(x + 30, y - 6.5); ctx.lineTo(x + 38, y - 5); ctx.lineTo(x + 30, y - 1.5); ctx.fill(); },
    musket: (ctx, x, y) => { line(ctx, x - 10, y + 1, x + 4, y - 1, 3.5, '#6b4423'); line(ctx, x + 2, y - 1, x + 22, y - 3, 2, '#4a4a4a'); },
    knife: (ctx, x, y, ang) => rotStick(ctx, x, y, ang - 1.3, 0, 0, 0, c => { c.fillStyle = '#222'; c.fillRect(-2, -1, 4, 2); c.fillStyle = '#c8ccd2'; c.fillRect(2, -1, 7, 2); }),
    rifle: (ctx, x, y) => { ctx.fillStyle = '#2a2a2a'; ctx.fillRect(x - 9, y - 2, 26, 3); ctx.fillStyle = '#4a3a2a'; ctx.fillRect(x - 11, y - 2, 6, 5); ctx.fillStyle = '#111'; ctx.fillRect(x + 3, y + 1, 2, 4); },
    eblade: (ctx, x, y, ang) => rotStick(ctx, x, y, ang - 1.6, 0, 0, 0, c => { c.fillStyle = '#444'; c.fillRect(-2, -1.5, 5, 3); c.shadowColor = '#ff3df0'; c.shadowBlur = 8; c.fillStyle = '#ff8cf7'; c.fillRect(3, -1.2, 18, 2.4); c.shadowBlur = 0; }),
    plasma: (ctx, x, y, ang, atk) => { ctx.fillStyle = '#5a6278'; rr(ctx, x - 8, y - 3.5, 22, 6, 2); ctx.fill(); ctx.fillStyle = '#2b3040'; ctx.fillRect(x - 3, y + 1, 3, 5); ctx.shadowColor = '#2fe0ff'; ctx.shadowBlur = 8; circ(ctx, x + 14, y - 0.5, atk > 0 ? 3 : 1.8, '#9ff4ff'); ctx.shadowBlur = 0; },
  };
  const HEAD = {
    hair: c => { c.fillStyle = '#3a2412'; c.beginPath(); c.arc(0.5, -38.5, 5.3, Math.PI * 0.95, Math.PI * 2.1); c.fill(); },
    helm: c => { c.fillStyle = '#9aa3ad'; c.beginPath(); c.arc(1, -38, 5.6, Math.PI, 0); c.fill(); c.fillRect(0.4, -38, 1.4, 5); },
    hood: c => { c.fillStyle = '#3f6a2a'; c.beginPath(); c.arc(0.5, -37.5, 6.2, Math.PI * 0.75, Math.PI * 2.05); c.lineTo(-5, -32); c.fill(); },
    morion: c => { c.fillStyle = '#b8bec6'; c.beginPath(); c.ellipse(1, -40, 8, 2, 0, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(1, -40, 4.5, Math.PI, 0); c.fill(); },
    hat: (team) => c => { c.fillStyle = '#2a2a2a'; c.beginPath(); c.ellipse(1, -41, 8, 2.2, 0, 0, Math.PI * 2); c.fill(); c.fillRect(-3, -46, 8, 5); c.strokeStyle = team; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -45); c.quadraticCurveTo(-6, -52, -9, -46); c.stroke(); },
    beret: (team) => c => { c.fillStyle = team; c.beginPath(); c.ellipse(0, -41, 6.5, 2.8, -0.2, 0, Math.PI * 2); c.fill(); },
    combat: c => { c.fillStyle = '#56603e'; c.beginPath(); c.arc(1, -38.5, 6, Math.PI, 0); c.fill(); c.fillRect(-5, -39, 12, 1.6); },
    droid: c => { c.fillStyle = '#9aa4b8'; c.beginPath(); c.arc(1, -37, 5.8, 0, Math.PI * 2); c.fill(); c.shadowColor = '#2fe0ff'; c.shadowBlur = 6; c.fillStyle = '#2fe0ff'; c.fillRect(0, -39, 7, 2.2); c.shadowBlur = 0; },
    visor: c => { c.fillStyle = '#d8dde8'; c.beginPath(); c.arc(1, -37.5, 6, 0, Math.PI * 2); c.fill(); c.fillStyle = '#ff3df0'; c.fillRect(1, -39.5, 6, 3); },
  };

  // ---------------- heavies ----------------
  function mammoth(ctx, team, ph, atk, walking) {
    const w = walking ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      const lx = [-16, -6, 8, 16][i], sw = Math.sin(ph + i * 1.6) * 4 * w;
      ctx.fillStyle = i % 2 ? '#5a4234' : '#4d382c'; rr(ctx, lx - 4 + sw, -16, 8, 16, 3); ctx.fill();
    }
    ctx.fillStyle = '#6b4f3f'; ctx.beginPath(); ctx.ellipse(0, -26, 25, 16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#5a4030'; ctx.lineWidth = 1.2;
    for (let i = -20; i < 20; i += 5) { ctx.beginPath(); ctx.moveTo(i, -14); ctx.lineTo(i + 2, -8); ctx.stroke(); }
    const hb = Math.sin(atk * Math.PI) * 6;
    ctx.save(); ctx.translate(20, -30); ctx.rotate(hb * 0.04);
    circ(ctx, 0, 0, 12, '#6b4f3f');
    ctx.strokeStyle = '#5e4436'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(8, 4); ctx.quadraticCurveTo(18, 14 - hb, 12, 26 - hb); ctx.stroke();
    ctx.strokeStyle = '#f2ecd8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(6, 7); ctx.quadraticCurveTo(22, 12, 20, 0); ctx.stroke();
    circ(ctx, 5, -3, 1.4, '#111');
    ctx.restore();
    ctx.fillStyle = team; ctx.fillRect(-12, -40, 18, 4);
    ctx.save(); ctx.translate(-3, -38); ctx.scale(0.7, 0.7);
    person(ctx, { skin: '#d8a070', body: '#8a5a2b', legs: '#5a3a1a', head: HEAD.hair, weapon: W_.club, atk, phase: 0, walking: false, team });
    ctx.restore();
  }
  function knight(ctx, team, ph, atk, walking) {
    const w = walking ? 1 : 0;
    for (let i = 0; i < 4; i++) {
      const lx = [-14, -8, 8, 13][i], a = Math.sin(ph * 1.3 + i * 1.7) * 0.5 * w;
      ctx.save(); ctx.translate(lx, -18); ctx.rotate(a); ctx.fillStyle = '#6a4424'; ctx.fillRect(-1.6, 0, 3.2, 18); ctx.restore();
    }
    ctx.fillStyle = '#7d5230'; ctx.beginPath(); ctx.ellipse(0, -24, 19, 8.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(12, -28); ctx.lineTo(20, -42); ctx.lineTo(26, -40); ctx.lineTo(18, -24); ctx.fill();
    ctx.beginPath(); ctx.ellipse(25, -39, 6, 3.5, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3a2412'; ctx.beginPath(); ctx.moveTo(-18, -26); ctx.quadraticCurveTo(-26, -20, -22, -10); ctx.lineTo(-19, -22); ctx.fill();
    ctx.fillStyle = team; ctx.beginPath(); ctx.moveTo(-14, -30); ctx.lineTo(12, -30); ctx.lineTo(10, -16); ctx.lineTo(-12, -16); ctx.fill();
    ctx.save(); ctx.translate(-2, -28); ctx.scale(0.8, 0.8);
    person(ctx, { skin: '#e0b08a', body: '#9aa3ad', legs: '#6b7480', head: c => { HEAD.helm(c); c.fillStyle = team; c.fillRect(-1, -48, 3, 6); }, atk: 0, armRest: 0.15, swing: 0,
      weapon: (c, x, y) => { const th = Math.sin(atk * Math.PI) * 8; line(c, x - 10 + th, y, x + 34 + th, y - 2, 2.4, '#8a6a3a'); c.fillStyle = '#d0d6dc'; c.beginPath(); c.moveTo(x + 34 + th, y - 4); c.lineTo(x + 42 + th, y - 2); c.lineTo(x + 34 + th, y); c.fill(); }, team });
    ctx.restore();
  }
  function cannon(ctx, team, ph, atk) {
    const rec = Math.max(0, Math.sin(atk * Math.PI)) * -5;
    ctx.save(); ctx.translate(rec, 0);
    ctx.fillStyle = '#5a3a1e'; ctx.beginPath(); ctx.moveTo(-18, -8); ctx.lineTo(10, -14); ctx.lineTo(12, -8); ctx.lineTo(-20, -2); ctx.fill();
    ctx.save(); ctx.translate(-2, -16); ctx.rotate(-0.12);
    ctx.fillStyle = '#3a3a3a'; rr(ctx, -12, -4.5, 34, 9, 4); ctx.fill(); ctx.fillStyle = '#555'; ctx.fillRect(18, -5.5, 4, 11); ctx.fillStyle = team; ctx.fillRect(-6, -4.5, 3, 9);
    ctx.restore();
    const wr = ph * 0.6;
    circ(ctx, -4, -8, 8.5, '#6b4423'); circ(ctx, -4, -8, 6, '#4a2e16');
    ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 1.4;
    for (let k = 0; k < 4; k++) { const a = wr + k * Math.PI / 4; ctx.beginPath(); ctx.moveTo(-4 - Math.cos(a) * 7, -8 - Math.sin(a) * 7); ctx.lineTo(-4 + Math.cos(a) * 7, -8 + Math.sin(a) * 7); ctx.stroke(); }
    ctx.restore();
    ctx.save(); ctx.translate(-24, 0); ctx.scale(0.72, 0.72);
    person(ctx, { skin: '#e0b08a', body: '#6a3a5a', legs: '#3a2a2a', head: HEAD.hat(team), atk: 0, armRest: 0.2, swing: 0, team, phase: ph, walking: false,
      weapon: (c, x, y) => line(c, x, y, x + 12, y - 2, 1.5, '#6b4423') });
    ctx.restore();
  }
  function tank(ctx, team, ph, atk) {
    const rec = Math.max(0, Math.sin(atk * Math.PI)) * -4;
    ctx.fillStyle = '#2a2a26'; rr(ctx, -26, -12, 52, 12, 6); ctx.fill();
    for (let i = 0; i < 5; i++) { circ(ctx, -19 + i * 9.5, -6, 4, '#4a4a42'); circ(ctx, -19 + i * 9.5, -6, 1.5, '#222'); }
    ctx.fillStyle = '#3a3a34'; for (let i = 0; i < 9; i++) ctx.fillRect(-24 + ((i * 6 + ph * 6) % 50), -12.5, 2, 2);
    ctx.fillStyle = '#5b6b35'; ctx.beginPath(); ctx.moveTo(-24, -12); ctx.lineTo(24, -12); ctx.lineTo(20, -22); ctx.lineTo(-20, -22); ctx.fill();
    ctx.fillStyle = '#4e5c2d'; rr(ctx, -10 + rec * 0.3, -31, 22, 10, 4); ctx.fill();
    ctx.fillStyle = '#3c4623'; ctx.fillRect(10 + rec, -28, 24, 4);
    ctx.fillStyle = team; ctx.fillRect(-16, -20, 6, 6);
    circ(ctx, -2 + rec * 0.3, -32, 2, '#3c4623');
  }
  function mech(ctx, team, ph, atk, walking) {
    const w = walking ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const a = Math.sin(ph + i * Math.PI) * 0.45 * w;
      ctx.save(); ctx.translate(i ? 6 : -6, -34); ctx.rotate(a);
      ctx.fillStyle = i ? '#6a7288' : '#5a6276'; ctx.fillRect(-3, 0, 6, 17);
      ctx.translate(0, 17); ctx.rotate(-a * 1.4 + 0.25 * w * Math.max(0, Math.sin(ph + i * Math.PI)));
      ctx.fillRect(-2.5, 0, 5, 17); ctx.fillStyle = '#3a4050'; ctx.fillRect(-5, 15, 11, 3);
      ctx.restore();
    }
    const bob = Math.abs(Math.sin(ph)) * 1.5 * w;
    ctx.save(); ctx.translate(0, -bob);
    ctx.fillStyle = '#8892a6'; rr(ctx, -15, -58, 30, 24, 5); ctx.fill();
    ctx.fillStyle = team; ctx.fillRect(-15, -44, 30, 3);
    ctx.shadowColor = '#2fe0ff'; ctx.shadowBlur = 8; ctx.fillStyle = '#2fe0ff'; ctx.fillRect(2, -54, 11, 4); ctx.shadowBlur = 0;
    ctx.fillStyle = '#5a6276'; rr(ctx, 4, -42, 26, 7, 3); ctx.fill();
    ctx.fillStyle = '#3a4050'; ctx.fillRect(28, -41, 6, 5);
    if (atk > 0 && atk < 0.4) { ctx.shadowColor = '#ff3df0'; ctx.shadowBlur = 10; circ(ctx, 35, -38.5, 4, '#ffb0fa'); ctx.shadowBlur = 0; }
    ctx.fillStyle = '#6a7288'; ctx.fillRect(-20, -60, 8, 10);
    ctx.restore();
  }

  // unit type -> draw function
  function drawUnit(ctx, type, side, ph, atk, walking) {
    const team = TEAM[side];
    const age = Math.floor(type / 3), kind = type % 3;
    const P = { phase: ph, atk, walking, team };
    if (kind === 2) {
      [mammoth, knight, cannon, tank, mech][age](ctx, team, ph, atk, walking);
      return;
    }
    const o = Object.assign({}, P);
    switch (type) {
      case 0: Object.assign(o, { skin: '#d8a070', body: '#8a5a2b', legs: '#5a3a1a', head: HEAD.hair, weapon: W_.club }); break;
      case 1: Object.assign(o, { skin: '#d8a070', body: '#9a6a3a', legs: '#5a3a1a', head: HEAD.hair, weapon: W_.sling, swing: 2.2 }); break;
      case 3: Object.assign(o, { body: '#8d96a0', legs: '#56606a', head: HEAD.helm, weapon: W_.sword, front: c => { c.fillStyle = team; rr(c, 3, -30, 7, 12, 2); c.fill(); c.fillStyle = '#e7c34a'; c.fillRect(5.6, -27, 1.8, 6); } }); break;
      case 4: Object.assign(o, { body: '#4f7a33', legs: '#4a3a24', head: HEAD.hood, weapon: W_.bow, armRest: -0.1, swing: 0.05 }); break;
      case 6: Object.assign(o, { body: '#8a2f3f', legs: '#3a2a2a', head: HEAD.morion, weapon: W_.pike, armRest: 0.2, swing: -0.3 }); break;
      case 7: Object.assign(o, { body: '#3f4f8a', legs: '#2a2a3a', head: HEAD.hat(team), weapon: W_.musket, armRest: 0.05, swing: 0.1 }); break;
      case 9: Object.assign(o, { body: '#4a5a3a', legs: '#2f3a28', head: HEAD.beret(team), weapon: W_.knife }); break;
      case 10: Object.assign(o, { body: '#5b6b45', legs: '#3c4630', head: HEAD.combat, weapon: W_.rifle, armRest: 0.05, swing: 0.08 }); break;
      case 12: Object.assign(o, { skin: '#aab4c6', body: '#7a849a', legs: '#5a6276', head: HEAD.droid, weapon: W_.eblade }); break;
      case 13: Object.assign(o, { body: '#e0e4ee', legs: '#9aa2b4', head: HEAD.visor, weapon: W_.plasma, armRest: 0.05, swing: 0.08 }); break;
    }
    person(ctx, o);
  }
  // logical sprite height for hp bars
  function unitHeight(type) { return [46, 44, 64][type % 3] + (type === 14 ? 2 : 0) - (type === 11 ? 26 : 0) - (type === 8 ? 18 : 0); }

  // ---------------- bases ----------------
  const SLOT_Y = [62, 106, 150];
  function drawBase(ctx, side, age, hpr, t) {
    const team = TEAM[side];
    ctx.lineCap = 'butt';
    if (age === 0) {
      ctx.fillStyle = '#6d625a'; ctx.beginPath(); ctx.moveTo(-70, 0); ctx.quadraticCurveTo(-75, -120, -30, -170); ctx.quadraticCurveTo(10, -190, 35, -150); ctx.quadraticCurveTo(60, -100, 55, 0); ctx.fill();
      ctx.fillStyle = '#5a5049'; ctx.beginPath(); ctx.moveTo(-50, 0); ctx.quadraticCurveTo(-55, -90, -20, -120); ctx.quadraticCurveTo(-30, -60, -10, 0); ctx.fill();
      ctx.fillStyle = '#1f1612'; ctx.beginPath(); ctx.ellipse(10, 0, 22, 40, 0, Math.PI, 0); ctx.fill();
      for (let i = 0; i < 6; i++) { ctx.fillStyle = '#7a5530'; ctx.beginPath(); ctx.moveTo(40 + i * 5, 0); ctx.lineTo(42 + i * 5, -24 - (i % 2) * 6); ctx.lineTo(44 + i * 5, 0); ctx.fill(); }
      line(ctx, 30, 0, 30, -38, 3, '#5a3a1a');
      const fl = Math.sin(t * 14) * 2;
      ctx.fillStyle = '#ff9a2a'; ctx.beginPath(); ctx.moveTo(26, -38); ctx.quadraticCurveTo(30, -52 - fl, 34, -38); ctx.fill(); circ(ctx, 30, -40, 3, '#ffe07a');
      line(ctx, -20, -175, -20, -215, 2.5, '#5a3a1a'); ctx.fillStyle = team; ctx.beginPath(); ctx.moveTo(-20, -215); ctx.lineTo(4 + Math.sin(t * 4) * 2, -207); ctx.lineTo(-20, -199); ctx.fill();
    } else if (age === 1) {
      ctx.fillStyle = '#9a9a92'; ctx.fillRect(-55, -165, 90, 165);
      ctx.fillStyle = '#8a8a82'; ctx.fillRect(-72, -120, 26, 120); ctx.fillRect(28, -120, 30, 120);
      for (let i = 0; i < 6; i++) ctx.fillRect(-55 + i * 16, -177, 10, 12);
      for (const tx of [-72, 28]) for (let i = 0; i < 2; i++) ctx.fillRect(tx + i * 16, -130, 10, 10);
      ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1;
      for (let y = -160; y < 0; y += 12) { ctx.beginPath(); ctx.moveTo(-55, y); ctx.lineTo(35, y); ctx.stroke(); }
      ctx.fillStyle = '#3a2a1a'; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-14, -34); ctx.arc(0, -34, 14, Math.PI, 0); ctx.lineTo(14, 0); ctx.fill();
      ctx.fillStyle = '#1f1a14'; ctx.fillRect(-30, -120, 8, 16); ctx.fillRect(4, -120, 8, 16);
      line(ctx, -10, -177, -10, -225, 2.5, '#4a3a2a'); ctx.fillStyle = team; ctx.beginPath(); ctx.moveTo(-10, -225); ctx.lineTo(18 + Math.sin(t * 4) * 3, -216); ctx.lineTo(-10, -206); ctx.fill();
    } else if (age === 2) {
      ctx.fillStyle = '#b8a07a'; ctx.beginPath(); ctx.moveTo(-80, 0); ctx.lineTo(-70, -110); ctx.lineTo(50, -110); ctx.lineTo(62, 0); ctx.fill();
      ctx.fillStyle = '#a58c66'; ctx.fillRect(-40, -175, 56, 70);
      ctx.fillStyle = '#7a3a2a'; ctx.beginPath(); ctx.moveTo(-46, -175); ctx.lineTo(-12, -215); ctx.lineTo(22, -175); ctx.fill();
      ctx.fillStyle = '#2a2018'; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(-50 + i * 30, -70, 5, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillRect(-26, -150, 8, 14); ctx.fillRect(-4, -150, 8, 14);
      ctx.fillStyle = '#3a2a1a'; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-14, -30); ctx.arc(0, -30, 14, Math.PI, 0); ctx.lineTo(14, 0); ctx.fill();
      ctx.fillStyle = '#c8b08a'; for (let i = 0; i < 8; i++) ctx.fillRect(-72 + i * 16, -118, 10, 8);
      line(ctx, -12, -215, -12, -245, 2, '#3a2a1a'); ctx.fillStyle = team; ctx.beginPath(); ctx.moveTo(-12, -245); ctx.lineTo(14 + Math.sin(t * 4) * 3, -237); ctx.lineTo(-12, -229); ctx.fill();
    } else if (age === 3) {
      ctx.fillStyle = '#8a8c86'; ctx.beginPath(); ctx.moveTo(-75, 0); ctx.lineTo(-60, -170); ctx.lineTo(40, -170); ctx.lineTo(58, 0); ctx.fill();
      ctx.fillStyle = '#76786f'; ctx.fillRect(-60, -178, 100, 10);
      ctx.fillStyle = '#1e1e1c'; ctx.fillRect(-40, -140, 60, 8); ctx.fillRect(-40, -90, 60, 8);
      ctx.fillStyle = '#2a2a28'; ctx.fillRect(-16, -40, 32, 40);
      ctx.fillStyle = '#b9a876'; for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) { rr(ctx, 44 + i * 12 + r * 6, -8 - r * 8, 13, 8, 3); ctx.fill(); }
      const da = Math.sin(t * 0.8) * 0.6;
      line(ctx, -30, -178, -30, -205, 2.5, '#444');
      ctx.save(); ctx.translate(-30, -207); ctx.rotate(da); ctx.fillStyle = '#ccc'; ctx.beginPath(); ctx.ellipse(0, 0, 14, 5, 0, 0, Math.PI); ctx.fill(); ctx.restore();
      line(ctx, 20, -178, 20, -230, 1.5, '#333'); circ(ctx, 20, -230, 2.5, (t * 2 % 1) < 0.5 ? '#ff3030' : '#601010');
      ctx.fillStyle = team; ctx.fillRect(-55, -165, 10, 150);
    } else {
      ctx.fillStyle = '#2a2f45'; ctx.beginPath(); ctx.moveTo(-80, 0); ctx.lineTo(-62, -40); ctx.lineTo(52, -40); ctx.lineTo(66, 0); ctx.fill();
      ctx.fillStyle = 'rgba(160,200,255,0.25)'; ctx.beginPath(); ctx.arc(-6, -40, 62, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(160,220,255,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(-6, -40, 62, Math.PI, 0); ctx.stroke();
      const pulse = 0.6 + Math.sin(t * 3) * 0.3;
      ctx.shadowColor = team; ctx.shadowBlur = 20; circ(ctx, -6, -70, 16 * pulse + 6, team); ctx.shadowBlur = 0;
      circ(ctx, -6, -70, 7, '#fff');
      ctx.fillStyle = '#3a4060'; ctx.fillRect(28, -175, 10, 140); ctx.fillRect(-56, -150, 8, 112);
      ctx.strokeStyle = TEAM[side]; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(33, -180 + Math.sin(t * 2) * 3, 16, 4, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#2fe0ff'; ctx.fillRect(-60, -6, 126, 3);
    }
    // turret brackets
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (const y of SLOT_Y) ctx.fillRect(30, -y, 24, 5);
    // damage smoke
    if (hpr < 0.6) {
      const n = hpr < 0.3 ? 4 : 2;
      for (let i = 0; i < n; i++) { const k = (t * 0.4 + i / n) % 1; circ(ctx, -20 + i * 18 + k * 10, -120 - k * 90, (6 + k * 18), `rgba(40,40,40,${0.45 * (1 - k)})`); }
      if (hpr < 0.3) { const f = Math.sin(t * 20) * 2; ctx.fillStyle = '#ff7a20'; ctx.beginPath(); ctx.moveTo(-30, -100); ctx.quadraticCurveTo(-25, -122 - f, -18, -100); ctx.fill(); }
    }
  }

  // ---------------- turrets ----------------
  function drawTurret(ctx, side, age, aim, kick) {
    const team = TEAM[side];
    ctx.fillStyle = '#3a3a3a'; ctx.fillRect(-8, -4, 16, 4);
    ctx.save(); ctx.translate(0, -8); ctx.rotate(aim);
    const k = -kick * 4;
    if (age === 0) { ctx.fillStyle = '#7a5530'; ctx.fillRect(-10, -3, 20, 6); line(ctx, -6, 0, 14 + k, -10, 3, '#6b4423'); circ(ctx, 15 + k, -11, 4, '#888'); }
    else if (age === 1) { ctx.fillStyle = '#7a5530'; ctx.fillRect(-12 + k, -2, 26, 4); ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(8 + k, 0, 10, -1.4, 1.4); ctx.stroke(); line(ctx, 10 + k, -2, 22 + k, -1, 1.5, '#ccc'); }
    else if (age === 2) { ctx.fillStyle = '#b07a3a'; rr(ctx, -8 + k, -4, 26, 8, 3); ctx.fill(); ctx.fillStyle = '#8a5a2a'; ctx.fillRect(16 + k, -5, 3, 10); }
    else if (age === 3) { ctx.fillStyle = '#2a2a2a'; ctx.fillRect(-8 + k, -3.5, 30, 5); ctx.fillStyle = '#3c4623'; rr(ctx, -10 + k, -6, 14, 10, 2); ctx.fill(); ctx.fillStyle = '#1a1a1a'; for (let i = 0; i < 4; i++) ctx.fillRect(6 + i * 4 + k, -5, 1.5, 9); }
    else { ctx.fillStyle = '#5a6278'; rr(ctx, -10 + k, -6, 32, 12, 4); ctx.fill(); ctx.shadowColor = team; ctx.shadowBlur = 10; ctx.fillStyle = team; ctx.fillRect(-4 + k, -2, 18, 4); ctx.shadowBlur = 0; circ(ctx, 23 + k, 0, 3, '#9ff4ff'); }
    ctx.restore();
    ctx.fillStyle = team; ctx.fillRect(-8, -2, 4, 2);
  }

  // ---------------- projectiles / fx ----------------
  const PROJ = {
    stone: (ctx) => circ(ctx, 0, 0, 2.6, '#8a8a8a'),
    arrow: (ctx) => { line(ctx, -9, 0, 7, 0, 1.4, '#a07a40'); ctx.fillStyle = '#ddd'; ctx.beginPath(); ctx.moveTo(7, -2.5); ctx.lineTo(12, 0); ctx.lineTo(7, 2.5); ctx.fill(); },
    ball: (ctx) => circ(ctx, 0, 0, 4, '#222'),
    bullet: (ctx) => line(ctx, -10, 0, 4, 0, 1.6, 'rgba(255,230,140,0.95)'),
    shell: (ctx) => { ctx.fillStyle = '#3a3a2a'; rr(ctx, -5, -2.5, 10, 5, 2); ctx.fill(); },
    laser: (ctx, team) => { ctx.shadowColor = team; ctx.shadowBlur = 8; line(ctx, -12, 0, 6, 0, 2.6, '#fff'); ctx.shadowBlur = 0; },
    rock: (ctx) => circ(ctx, 0, 0, 5, '#7a6a5a'),
  };
  // projectile kind + flight time + arc for a shot from a unit type, or a turret age (type = 100 + age)
  function shotStyle(type) {
    if (type >= 100) { const a = type - 100; return [{ p: 'rock', t: 0.6, arc: 60 }, { p: 'arrow', t: 0.35, arc: 10 }, { p: 'ball', t: 0.4, arc: 25 }, { p: 'bullet', t: 0.15, arc: 0 }, { p: 'laser', t: 0.15, arc: 0 }][a]; }
    switch (type) {
      case 1: return { p: 'stone', t: 0.45, arc: 35 };
      case 4: return { p: 'arrow', t: 0.4, arc: 25 };
      case 7: return { p: 'bullet', t: 0.12, arc: 0, flash: true };
      case 8: return { p: 'ball', t: 0.5, arc: 30, boom: true };
      case 10: return { p: 'bullet', t: 0.1, arc: 0, flash: true };
      case 11: return { p: 'shell', t: 0.25, arc: 6, boom: true, flash: true };
      case 13: return { p: 'laser', t: 0.15, arc: 0 };
      case 14: return { p: 'laser', t: 0.12, arc: 0, boom: true };
      default: return null; // melee: impact spark only
    }
  }

  function explosion(ctx, x, y, r, k, age) {
    const cols = [['#ffcf6a', '#ff6a2a'], ['#ffe08a', '#d07a2a'], ['#fff0b0', '#ff8a30'], ['#ffe9a0', '#ff5a1a'], ['#d0f8ff', '#ff3df0']][age || 0];
    ctx.globalAlpha = Math.max(0, 1 - k);
    circ(ctx, x, y, r * (0.4 + k), cols[1]);
    circ(ctx, x, y, r * (0.25 + k * 0.6), cols[0]);
    ctx.globalAlpha = Math.max(0, 0.6 - k) ;
    circ(ctx, x, y - r * k, r * (0.5 + k * 1.2), 'rgba(60,60,60,0.6)');
    ctx.globalAlpha = 1;
  }

  // falling special object at height h above ground (logical), age-specific
  function specialFaller(ctx, age, team, kOf) {
    if (age === 0) { ctx.fillStyle = 'rgba(255,140,40,0.5)'; ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(28, -40); ctx.lineTo(6, 4); ctx.fill(); circ(ctx, 0, 0, 9, '#5a4030'); circ(ctx, -2, -2, 5, '#ff8a3a'); }
    else if (age === 1) { ctx.save(); ctx.rotate(1.35); PROJ.arrow(ctx); ctx.restore(); }
    else if (age === 2) { circ(ctx, 0, 0, 6, '#1e1e1e'); ctx.fillStyle = 'rgba(80,80,80,0.4)'; ctx.fillRect(-1.5, -26, 3, 22); }
    else if (age === 3) { ctx.fillStyle = '#2f3a26'; rr(ctx, -3.5, -9, 7, 16, 3); ctx.fill(); ctx.fillStyle = '#555'; ctx.fillRect(-5, -11, 10, 3); }
    else { ctx.shadowColor = team; ctx.shadowBlur = 12; circ(ctx, 0, 0, 4, '#fff'); ctx.shadowBlur = 0; }
  }
  function plane(ctx, team) {
    ctx.fillStyle = '#4b5a3a'; rr(ctx, -30, -6, 60, 12, 6); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-18, -26); ctx.lineTo(-8, -26); ctx.lineTo(10, 0); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-18, 22); ctx.lineTo(-8, 22); ctx.lineTo(10, 0); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-28, -2); ctx.lineTo(-36, -14); ctx.lineTo(-30, -14); ctx.lineTo(-22, -2); ctx.fill();
    circ(ctx, 0, -2, 3, team);
    ctx.fillStyle = '#9ad'; ctx.fillRect(18, -5, 7, 4);
  }

  // small canvas icon of a unit for HUD buttons
  function unitIcon(type, side, size) {
    const c = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = size * dpr;
    const ctx = c.getContext('2d');
    const kind = type % 3;
    const sc = (kind === 2 ? size / 70 : size / 52) * dpr;
    ctx.translate(c.width / 2 - (kind === 2 ? 2 : 2) * sc, c.height - 4 * dpr);
    ctx.scale(sc, sc);
    drawUnit(ctx, type, side, 0.6, 0, false);
    return c;
  }
  function turretIcon(age, side, size) {
    const c = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = size * dpr;
    const ctx = c.getContext('2d');
    ctx.translate(c.width * 0.4, c.height * 0.7); ctx.scale(size / 34 * dpr, size / 34 * dpr);
    drawTurret(ctx, side, age, -0.15, 0);
    return c;
  }

  window.EraArt = { TEAM, TEAM_DARK, PAL, SLOT_Y, background, drawUnit, unitHeight, drawBase, drawTurret, PROJ, shotStyle, explosion, specialFaller, plane, unitIcon, turretIcon, circ, line, rr };
})();
