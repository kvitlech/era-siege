/* Era Siege — original art, drawn with canvas shapes.
 * Units, bases and turrets are drawn once per pose into cached sprites that get a
 * bold cartoon outline and soft shading, then blitted every frame.
 * Draw functions work in logical units: origin at the feet / ground, facing +x. */
(function () {
  'use strict';
  const TEAM = ['#2f8ff0', '#e8403a'];
  const TEAM_DARK = ['#1b5aa0', '#9a2020'];
  const TEAM_LIGHT = ['#8cc8ff', '#ff9a90'];
  const INK = '#1a110b';
  const PAL = [
    { name: 'Stone Age', ui: '#e08a3c' },
    { name: 'Medieval', ui: '#5aa9e6' },
    { name: 'Renaissance', ui: '#d0903e' },
    { name: 'Modern', ui: '#8fa36b' },
    { name: 'Future', ui: '#9a5cff' },
  ];

  // ---------- helpers ----------
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function frr(ctx, x, y, w, h, r, c) { ctx.fillStyle = c; rr(ctx, x, y, w, h, r); ctx.fill(); }
  function circ(ctx, x, y, r, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2); ctx.fill(); }
  function ell(ctx, x, y, rx, ry, rot, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot || 0, 0, Math.PI * 2); ctx.fill(); }
  function line(ctx, x1, y1, x2, y2, w, c) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function poly(ctx, pts, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); ctx.fill(); }
  function seeded(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt)), g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt)), b = Math.max(0, Math.min(255, (n & 255) + amt));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function rot(ctx, x, y, a, fn) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); fn(ctx); ctx.restore(); }

  // ---------- sprite cache: outline + shading ----------
  const cache = new Map();
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }
  function sprite(key, scale, box, draw, opts) {
    const k = key + '@' + scale.toFixed(4);
    let c = cache.get(k);
    if (c) return c;
    if (cache.size > 3000) cache.clear();
    opts = opts || {};
    const th = Math.max(1, Math.min(4, (opts.outline || 1.25) * scale));
    const pad = Math.ceil(th) + 2;
    const w = Math.ceil((box[2] - box[0]) * scale) + pad * 2, h = Math.ceil((box[3] - box[1]) * scale) + pad * 2;
    const ox = pad - box[0] * scale, oy = pad - box[1] * scale;
    const src = makeCanvas(w, h), sx = src.getContext('2d');
    sx.translate(ox, oy); sx.scale(scale, scale);
    draw(sx);
    const sil = makeCanvas(w, h), lx = sil.getContext('2d');
    lx.drawImage(src, 0, 0); lx.globalCompositeOperation = 'source-in'; lx.fillStyle = opts.ink || INK; lx.fillRect(0, 0, w, h);
    const out = makeCanvas(w, h), ox2 = out.getContext('2d');
    const steps = th > 2 ? 12 : 8;
    for (let i = 0; i < steps; i++) { const a = i / steps * Math.PI * 2; ox2.drawImage(sil, Math.cos(a) * th, Math.sin(a) * th); }
    ox2.drawImage(src, 0, 0);
    if (!opts.noShade) {
      ox2.globalCompositeOperation = 'source-atop';
      const g = ox2.createLinearGradient(0, 0, w * 0.35, h);
      g.addColorStop(0, 'rgba(255,255,255,0.14)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.2)');
      ox2.fillStyle = g; ox2.fillRect(0, 0, w, h);
    }
    c = { canvas: out, ox, oy };
    cache.set(k, c);
    return c;
  }
  function blit(ctx, spr, x, y, flip) {
    if (flip) { ctx.save(); ctx.translate(x, y); ctx.scale(-1, 1); ctx.drawImage(spr.canvas, -spr.ox, -spr.oy); ctx.restore(); }
    else ctx.drawImage(spr.canvas, Math.round(x - spr.ox), Math.round(y - spr.oy));
  }

  // ---------- people ----------
  function leg(ctx, a, bend, c, boot, bootLen) {
    ctx.save(); ctx.translate(0, -19); ctx.rotate(a);
    frr(ctx, -2.9, -1, 5.8, 11, 2.6, c);
    ctx.translate(0, 9.5); ctx.rotate(bend);
    frr(ctx, -2.6, 0, 5.2, 9.5, 2.4, shade(c, -8));
    frr(ctx, -2.8, 7.4, bootLen || 8.2, 3.6, 1.6, boot);
    ctx.restore();
  }
  function arm(ctx, sx, sy, ang, len, w, c, hand) {
    const ex = sx + Math.cos(ang + 0.35) * len * 0.5, ey = sy + Math.sin(ang + 0.35) * len * 0.5;
    const hx = sx + Math.cos(ang) * len, hy = sy + Math.sin(ang) * len;
    line(ctx, sx, sy, ex, ey, w, c); line(ctx, ex, ey, hx, hy, w * 0.9, c);
    if (hand) circ(ctx, hx, hy, w * 0.62, hand);
    return [hx, hy];
  }
  function person(ctx, o) {
    const ph = o.phase || 0, walk = o.walking ? 1 : 0;
    const sw = Math.sin(ph) * 0.55 * walk;
    const skin = o.skin || '#e8b48a';
    const boot = o.boots || shade(o.legs, -35);
    const bob = walk ? -Math.abs(Math.cos(ph)) * 1.1 : 0;
    ctx.save(); ctx.translate(0, bob);
    if (o.back) o.back(ctx);
    // back arm
    arm(ctx, -1.5, -31, Math.PI / 2 + 0.25 - sw * 0.8, 13, 3.6, shade(o.sleeve || o.body, -28), shade(skin, -25));
    // legs
    leg(ctx, -sw, Math.max(0, Math.sin(ph + Math.PI)) * 0.8 * walk + 0.05, shade(o.legs, -22), shade(boot, -15), o.bootLen);
    leg(ctx, sw, Math.max(0, Math.sin(ph)) * 0.8 * walk + 0.05, o.legs, boot, o.bootLen);
    // torso
    ctx.fillStyle = o.body;
    ctx.beginPath(); ctx.moveTo(-6, -17); ctx.lineTo(-7.2, -31); ctx.quadraticCurveTo(0, -36.5, 7.2, -31); ctx.lineTo(6.2, -17); ctx.quadraticCurveTo(0, -15, -6, -17); ctx.fill();
    if (o.torso) o.torso(ctx);
    if (o.belt) { ctx.fillStyle = o.belt; ctx.fillRect(-6.4, -20, 12.8, 3); }
    // head
    circ(ctx, 1, -42, 7.4, skin);
    circ(ctx, -2.2, -41.5, 1.8, shade(skin, -25));
    ell(ctx, 4.6, -43, 1.9, 2.3, 0, '#fff'); circ(ctx, 5.3, -42.8, 1.05, '#1a1a1a');
    line(ctx, 3, -46, 6.6, -45.6, 1.2, shade(o.hair || '#3a2412', 0));
    line(ctx, 5, -38.2, 7.4, -38.6, 1, shade(skin, -60));
    if (o.head) o.head(ctx);
    // front arm + weapon
    const atk = o.atk || 0;
    const ang = (o.armRest != null ? o.armRest : 0.55) - Math.sin(atk * Math.PI) * (o.swing != null ? o.swing : 1.7);
    const hx = 1.5 + Math.cos(ang) * 13, hy = -31 + Math.sin(ang) * 13;
    if (o.weaponBehind && o.weapon) o.weapon(ctx, hx, hy, ang, atk);
    arm(ctx, 1.5, -31, ang, 13, 3.9, o.sleeve || shade(o.body, 8), null);
    if (!o.weaponBehind && o.weapon) o.weapon(ctx, hx, hy, ang, atk);
    circ(ctx, hx, hy, 2.5, o.glove || skin);
    if (o.front) o.front(ctx, atk);
    ctx.restore();
  }

  const W_ = {
    club: (ctx, x, y, ang) => rot(ctx, x, y, ang - 1.9, c => { frr(c, -3, -2.3, 18, 4.6, 2, '#7a4b22'); circ(c, 16, 0, 5.4, '#8a5a2e'); circ(c, 17.5, -2, 1.3, '#d8d0c0'); circ(c, 15, 3, 1.1, '#d8d0c0'); }),
    sling: (ctx, x, y, ang, atk) => { const a = ang - 2.2 - atk * 5; line(ctx, x, y, x + Math.cos(a) * 11, y + Math.sin(a) * 11, 1.3, '#6a4220'); circ(ctx, x + Math.cos(a) * 11, y + Math.sin(a) * 11, 2.8, '#8d8d86'); },
    spear: (ctx, x, y) => { line(ctx, x - 16, y + 3, x + 26, y - 5, 2.4, '#7a5530'); poly(ctx, [x + 25, y - 8, x + 35, y - 6.5, x + 26, y - 1.5], '#b8b2a4'); },
    sword: (ctx, x, y, ang) => rot(ctx, x, y, ang - 1.6, c => { frr(c, -4, -1.6, 5, 3.2, 1, '#5a3a1a'); frr(c, 1, -4.2, 2.2, 8.4, 1, '#d4a838'); poly(c, [3, -1.8, 19, -1, 22, 0, 19, 1, 3, 1.8], '#e2e7ec'); line(c, 4, 0, 18, 0, 0.6, '#aab3bc'); }),
    bow: (ctx, x, y, ang, atk) => { ctx.strokeStyle = '#7a4a1e'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(x - 3, y, 13, -1.2, 1.2); ctx.stroke(); const pull = Math.sin(atk * Math.PI) * 6; line(ctx, x + 1.7, y - 12, x - 3 - pull, y, 0.8, '#eee'); line(ctx, x - 3 - pull, y, x + 1.7, y + 12, 0.8, '#eee'); if (atk < 0.6) { line(ctx, x - 3 - pull, y, x + 14, y, 1.2, '#c8a870'); poly(ctx, [x + 14, y - 2, x + 18, y, x + 14, y + 2], '#ccc'); } },
    pike: (ctx, x, y, ang, atk) => { const th = Math.sin(atk * Math.PI) * 6; line(ctx, x - 18 + th, y + 3, x + 36 + th, y - 5, 2.2, '#8a6a3a'); poly(ctx, [x + 35 + th, y - 8, x + 46 + th, y - 6, x + 36 + th, y - 2.5], '#d0d6dc'); },
    musket: (ctx, x, y) => { frr(ctx, x - 13, y - 1, 18, 5, 2, '#6b4423'); frr(ctx, x + 3, y - 2, 24, 2.6, 1, '#4a4a4a'); frr(ctx, x - 2, y - 3, 3, 3, 1, '#c8a040'); },
    knife: (ctx, x, y, ang) => rot(ctx, x, y, ang - 1.3, c => { frr(c, -2.5, -1.4, 5, 2.8, 1, '#222'); poly(c, [2.5, -1.4, 11, -0.4, 2.5, 1.4], '#d4d8de'); }),
    rifle: (ctx, x, y) => { frr(ctx, x - 13, y - 1, 9, 6, 2, '#5a4030'); frr(ctx, x - 6, y - 2.2, 30, 3.6, 1, '#2d2d2d'); frr(ctx, x + 2, y + 1, 3, 6, 1, '#1d1d1d'); frr(ctx, x - 1, y - 4.5, 6, 2.3, 1, '#3a3a3a'); },
    eblade: (ctx, x, y, ang) => rot(ctx, x, y, ang - 1.6, c => { frr(c, -3, -2, 6, 4, 1.5, '#4a4f60'); c.shadowColor = '#ff3df0'; c.shadowBlur = 8; frr(c, 3, -1.6, 22, 3.2, 1.6, '#ffb2fa'); c.shadowBlur = 0; frr(c, 3, -0.6, 21, 1.2, 0.6, '#fff'); }),
    plasma: (ctx, x, y, ang, atk) => { frr(ctx, x - 10, y - 4.5, 27, 8, 3, '#5c657e'); frr(ctx, x - 2, y + 1.5, 4, 6, 1, '#2b3040'); frr(ctx, x + 2, y - 3, 10, 2.4, 1, '#2fe0ff'); ctx.shadowColor = '#2fe0ff'; ctx.shadowBlur = 8; circ(ctx, x + 18, y - 0.5, atk > 0 && atk < 0.4 ? 4 : 2.2, '#bff8ff'); ctx.shadowBlur = 0; },
  };
  const HEAD = {
    cave: c => { ctx2(c, '#3a2412', [[-6, -45], [-5, -51], [0, -50], [3, -52], [7, -48], [8, -45], [3, -47.5], [-3, -46]]); ell(c, 2.5, -35.5, 5.5, 3.2, 0.1, '#3a2412'); },
    band: (team) => c => { ctx2(c, '#4a2c14', [[-6, -45], [-4, -51], [2, -51], [7, -48], [8, -45], [0, -47]]); c.fillStyle = team; c.fillRect(-6.5, -47.5, 14.5, 2.6); line(c, -6, -47, -10, -56, 1.6, '#f0e0c0'); },
    helm: c => { c.fillStyle = '#a4adb7'; c.beginPath(); c.arc(1, -43.5, 7.6, Math.PI, 0); c.fill(); frr(c, -7.5, -44.5, 17, 2.5, 1, '#8a939d'); frr(c, 0.4, -44, 2, 7, 1, '#8a939d'); },
    hood: c => { c.fillStyle = '#3f6a2a'; c.beginPath(); c.arc(0.5, -42.5, 8.2, Math.PI * 0.7, Math.PI * 2.08); c.lineTo(-7, -34); c.fill(); poly(c, [-6, -48, -12, -44, -7, -42], '#3f6a2a'); },
    morion: c => { ell(c, 1, -46.5, 10.5, 2.4, 0, '#c4cad2'); c.fillStyle = '#c4cad2'; c.beginPath(); c.arc(1, -46.5, 5.8, Math.PI, 0); c.fill(); poly(c, [-1, -52, 1, -56, 3, -52], '#c4cad2'); },
    hat: (team) => c => { ell(c, 1, -47.5, 11, 2.6, -0.05, '#2a2420'); frr(c, -4, -54, 10, 7, 2, '#2a2420'); c.strokeStyle = team; c.lineWidth = 2.6; c.beginPath(); c.moveTo(-1, -52); c.quadraticCurveTo(-9, -60, -13, -52); c.stroke(); },
    beret: (team) => c => { ell(c, 0, -48, 8, 3.4, -0.2, team); circ(c, -6, -47, 1.2, team); },
    combat: c => { c.fillStyle = '#5a6542'; c.beginPath(); c.arc(1, -44, 8, Math.PI, 0); c.fill(); frr(c, -7.6, -45, 17, 2.2, 1, '#4a5536'); c.strokeStyle = '#3e472c'; c.lineWidth = 0.7; for (let i = -6; i < 8; i += 3) { c.beginPath(); c.moveTo(i, -51); c.lineTo(i + 2, -45); c.stroke(); } },
    droid: c => { circ(c, 1, -42, 7.8, '#a8b2c6'); frr(c, -3, -45, 12, 4.2, 2, '#1b2030'); c.shadowColor = '#2fe0ff'; c.shadowBlur = 6; frr(c, 0, -44.2, 8.5, 2.4, 1, '#2fe0ff'); c.shadowBlur = 0; line(c, -2, -49, -4, -54, 1.2, '#8892a6'); circ(c, -4, -54.5, 1.4, '#ff3df0'); },
    visor: (team) => c => { circ(c, 1, -42.5, 8, '#eef1f7'); frr(c, 0, -46, 9, 5, 2.5, '#2a1f3f'); frr(c, 1.5, -45, 6, 1.4, 0.7, '#ff7ef6'); c.fillStyle = team; c.fillRect(-7, -44, 3, 5); },
  };
  function ctx2(c, col, pts) { c.fillStyle = col; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) c.lineTo(p[0], p[1]); c.closePath(); c.fill(); }

  // ---------- heavies ----------
  function mammoth(ctx, team, ph, atk, walking) {
    const w = walking ? 1 : 0;
    const legs = [[-17, 1.2], [-8, 0], [9, 2.4], [18, 0.6]];
    legs.forEach(([lx, off], i) => { const sw = Math.sin(ph + off * 2) * 4 * w; frr(ctx, lx - 5 + sw, -20, 10, 20, 4, i % 2 ? '#5d4232' : '#4f372a'); frr(ctx, lx - 5.5 + sw, -3, 11, 3.5, 1.5, '#3a2a20'); });
    ell(ctx, 0, -31, 28, 19, 0, '#6e4f3c');
    ctx.strokeStyle = '#5a3e2e'; ctx.lineWidth = 1.3;
    for (let i = -24; i < 24; i += 4.5) { ctx.beginPath(); ctx.moveTo(i, -16 - Math.abs(i) * 0.1); ctx.lineTo(i + 2, -10 - Math.abs(i) * 0.15); ctx.stroke(); }
    ell(ctx, -6, -44, 14, 6, 0, '#7d5c46');
    const hb = Math.sin(atk * Math.PI) * 7;
    rot(ctx, 23, -36, hb * 0.035, c => {
      circ(c, 0, 0, 13.5, '#6e4f3c'); circ(c, -3, -9, 7, '#6e4f3c');
      c.strokeStyle = '#644633'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(9, 5); c.quadraticCurveTo(20, 16 - hb, 13, 31 - hb); c.stroke();
      c.strokeStyle = '#f4eedc'; c.lineWidth = 3.6; c.beginPath(); c.moveTo(6, 9); c.quadraticCurveTo(26, 16, 24, -2); c.stroke();
      circ(c, 6, -4, 1.8, '#111'); circ(c, 6.6, -4.6, 0.6, '#fff');
      ell(c, -6, -2, 4, 6, 0.3, '#5d4232');
    });
    frr(ctx, -15, -52, 22, 6, 2, team);
    ctx.save(); ctx.translate(-4, -49); ctx.scale(0.72, 0.72);
    person(ctx, { skin: '#d8a070', body: '#9a6a34', legs: '#6a4a24', boots: '#6a4a24', head: HEAD.cave, weapon: W_.spear, armRest: 0.15, swing: 0.4, atk, phase: 0, walking: false, torso: furSpots });
    ctx.restore();
  }
  function furSpots(c) { for (const [x, y] of [[-3, -27], [2, -23], [-1, -20.5], [4, -29]]) ell(c, x, y, 1.6, 1.2, 0.3, '#5a3a18'); line(c, -5, -32, 5, -20, 1.4, '#e0d4b8'); }
  function knight(ctx, team, ph, atk, walking) {
    const w = walking ? 1 : 0;
    [[-15, 0], [-9, 2], [9, 1], [15, 3]].forEach(([lx, off], i) => { rot(ctx, lx, -21, Math.sin(ph * 1.2 + off * 1.6) * 0.55 * w, c => { frr(c, -2.2, 0, 4.4, 12, 2, i % 2 ? '#5e3c20' : '#6e4626'); frr(c, -2, 10, 4, 10, 2, '#6e4626'); frr(c, -2.8, 18, 5.6, 3.2, 1, '#222'); }); });
    ell(ctx, 0, -28, 21, 10, 0, '#7d5230');
    poly(ctx, [13, -33, 22, -49, 30, -46, 21, -28], '#7d5230');
    ell(ctx, 28, -45, 7.5, 4.2, 0.4, '#7d5230'); circ(ctx, 27, -48, 1, '#111');
    poly(ctx, [14, -38, 20, -52, 17, -40], '#2a1a0e');
    poly(ctx, [-20, -30, -30, -22, -26, -10, -21, -25], '#2a1a0e');
    ctx.fillStyle = team; ctx.beginPath(); ctx.moveTo(-17, -35); ctx.lineTo(14, -35); ctx.lineTo(11, -15); ctx.lineTo(-14, -15); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e7c34a'; ctx.fillRect(-17, -19, 31, 2.4);
    ctx.save(); ctx.translate(-2, -33); ctx.scale(0.82, 0.82);
    person(ctx, { body: '#a8b1bb', legs: '#7d8792', boots: '#5d6772', sleeve: '#a8b1bb', head: c => { frr(c, -6.8, -51, 15.5, 15, 3, '#b8c0c8'); frr(c, 1, -46, 7.5, 2, 1, '#1a1a1a'); poly(c, [-2, -51, 0, -62, 4, -51], team); }, atk: 0, armRest: 0.1, swing: 0,
      weapon: (c, x, y) => { const th = Math.sin(atk * Math.PI) * 10; line(c, x - 14 + th, y + 1, x + 40 + th, y - 3, 3, '#8a6a3a'); poly(c, [x + 40 + th, y - 6, x + 50 + th, y - 3, x + 40 + th, y], '#d8dde2'); poly(c, [x + 4 + th, y - 7, x + 10 + th, y - 1, x + 4 + th, y + 6], '#c0c8d0'); }, glove: '#7d8792' });
    ctx.restore();
  }
  function cannon(ctx, team, ph, atk) {
    const rec = Math.max(0, Math.sin(atk * Math.PI)) * -6;
    ctx.save(); ctx.translate(rec, 0);
    poly(ctx, [-22, -8, 12, -17, 15, -10, -24, 0], '#6a4222');
    ctx.save(); ctx.translate(-2, -20); ctx.rotate(-0.13);
    frr(ctx, -15, -6, 40, 12, 5.5, '#a07832'); frr(ctx, 20, -7, 6, 14, 2, '#8a6428');
    for (const bx of [-8, 4, 14]) frr(ctx, bx, -6.5, 2.4, 13, 1, '#8a6428');
    circ(ctx, -15, 0, 4.4, '#8a6428');
    ctx.fillStyle = team; ctx.fillRect(-4, -6, 3, 12);
    ctx.restore();
    const wr = ph * 0.55;
    circ(ctx, -5, -10, 10.5, '#7a4e24'); circ(ctx, -5, -10, 7.6, '#4e2e12');
    ctx.strokeStyle = '#a07a44'; ctx.lineWidth = 1.8;
    for (let k = 0; k < 4; k++) { const a = wr + k * Math.PI / 4; ctx.beginPath(); ctx.moveTo(-5 - Math.cos(a) * 8, -10 - Math.sin(a) * 8); ctx.lineTo(-5 + Math.cos(a) * 8, -10 + Math.sin(a) * 8); ctx.stroke(); }
    circ(ctx, -5, -10, 2.2, '#c8a040');
    ctx.restore();
    ctx.save(); ctx.translate(-30, 0); ctx.scale(0.74, 0.74);
    person(ctx, { body: '#6a3a5a', legs: '#3a2a2a', head: HEAD.hat(team), atk: 0, armRest: 0.15, swing: 0, phase: ph, walking: false, belt: '#2a1a10',
      weapon: (c, x, y) => { line(c, x - 4, y + 2, x + 16, y - 2, 2, '#6b4423'); frr(c, x + 15, y - 4.5, 5, 5, 2, '#3a2a1a'); } });
    ctx.restore();
  }
  function tank(ctx, team, ph, atk) {
    const rec = Math.max(0, Math.sin(atk * Math.PI)) * -5;
    frr(ctx, -30, -14, 60, 14, 7, '#2c2c27');
    for (let i = 0; i < 6; i++) { circ(ctx, -23 + i * 9.2, -7, 4.6, '#4f4f46'); circ(ctx, -23 + i * 9.2, -7, 1.7, '#222'); }
    ctx.fillStyle = '#3b3b34'; for (let i = 0; i < 11; i++) ctx.fillRect(-28 + ((i * 6 + ph * 7) % 58), -14.5, 2.4, 2.4);
    poly(ctx, [-28, -14, 28, -14, 23, -26, -24, -26], '#5e6e36');
    frr(ctx, -24, -27, 48, 3, 1, '#6e7e44');
    frr(ctx, -12 + rec * 0.3, -38, 26, 13, 5, '#52602e');
    frr(ctx, 12 + rec, -34, 28, 5, 2, '#3e4824'); frr(ctx, 36 + rec, -35, 5, 7, 1, '#323a1c');
    circ(ctx, -3 + rec * 0.3, -39, 3.2, '#3e4824');
    line(ctx, -9, -38, -14, -56, 1, '#2a2a2a');
    ctx.fillStyle = team; ctx.fillRect(-20, -24, 8, 7);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-16, -20.5, 2, 0, Math.PI * 2); ctx.fill();
  }
  function mech(ctx, team, ph, atk, walking) {
    const w = walking ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const a = Math.sin(ph + i * Math.PI) * 0.45 * w;
      rot(ctx, i ? 7 : -7, -40, a, c => {
        frr(c, -4, 0, 8, 20, 3, i ? '#737c94' : '#5f677e'); circ(c, 0, 19, 4, '#3a4050');
        c.translate(0, 19); c.rotate(-a * 1.4 + 0.3 * w * Math.max(0, Math.sin(ph + i * Math.PI)));
        frr(c, -3.4, 0, 6.8, 19, 3, i ? '#737c94' : '#5f677e'); frr(c, -7, 17, 15, 4.5, 2, '#3a4050');
      });
    }
    const bob = Math.abs(Math.sin(ph)) * 1.8 * w;
    ctx.save(); ctx.translate(0, -bob);
    frr(ctx, -18, -70, 36, 30, 7, '#8c96ac');
    frr(ctx, -18, -52, 36, 4, 1, team);
    frr(ctx, -10, -66, 26, 9, 4, '#1b2030');
    ctx.shadowColor = '#2fe0ff'; ctx.shadowBlur = 8; frr(ctx, -6, -63.5, 20, 4, 2, '#2fe0ff'); ctx.shadowBlur = 0;
    frr(ctx, 6, -50, 32, 9, 4, '#5f677e'); frr(ctx, 34, -49, 8, 7, 2, '#3a4050');
    frr(ctx, -25, -72, 10, 14, 3, '#737c94'); circ(ctx, -20, -74, 2, '#ff3df0');
    if (atk > 0 && atk < 0.4) { ctx.shadowColor = '#ff3df0'; ctx.shadowBlur = 12; circ(ctx, 44, -45.5, 5, '#ffc0fb'); ctx.shadowBlur = 0; }
    ctx.restore();
  }

  function drawUnit(ctx, type, side, ph, atk, walking) {
    const team = TEAM[side];
    const age = Math.floor(type / 3), kind = type % 3;
    if (kind === 2) { [mammoth, knight, cannon, tank, mech][age](ctx, team, ph, atk, walking); return; }
    const o = { phase: ph, atk, walking, team };
    switch (type) {
      case 0: Object.assign(o, { skin: '#d9a273', hair: '#3a2412', body: '#c8863a', legs: '#c8863a', boots: '#b88a5a', bootLen: 6.5, head: HEAD.cave, weapon: W_.club, torso: c => { furSpots(c); } }); break;
      case 1: Object.assign(o, { skin: '#d9a273', body: '#a87a48', legs: '#8a5a30', boots: '#b88a5a', bootLen: 6.5, head: HEAD.band(team), weapon: W_.sling, swing: 2.3, torso: c => { line(c, -6, -31, 5, -18, 2, '#6a4220'); } }); break;
      case 3: Object.assign(o, { body: '#9aa3ad', legs: '#6a7480', boots: '#4a3a2a', sleeve: '#8a939d', head: HEAD.helm, weapon: W_.sword, belt: '#5a3a1a',
        torso: c => { c.fillStyle = team; c.beginPath(); c.moveTo(-4.5, -33); c.lineTo(4.5, -33); c.lineTo(5, -15); c.lineTo(-5, -15); c.fill(); c.fillStyle = '#e7c34a'; c.fillRect(-0.9, -32, 1.8, 15); },
        front: c => { circ(c, 7, -25, 7.8, team); circ(c, 7, -25, 5.6, TEAM_DARK[team === TEAM[0] ? 0 : 1]); circ(c, 7, -25, 2, '#e7c34a'); } }); break;
      case 4: Object.assign(o, { body: '#4f7a33', legs: '#4a3a24', sleeve: '#466e2d', head: HEAD.hood, weapon: W_.bow, armRest: -0.1, swing: 0.05, belt: '#3a2a14',
        back: c => { rot(c, -6, -30, -0.35, q => { frr(q, -2.6, 0, 5.2, 15, 2, '#7a4a1e'); for (let i = 0; i < 3; i++) line(q, -1 + i, 0, -1 + i, -5, 1, '#e8e0c8'); }); },
        torso: c => { c.fillStyle = team; c.fillRect(-6.5, -24, 13, 2.2); } }); break;
      case 6: Object.assign(o, { body: team, legs: '#e7c34a', boots: '#3a2a1a', sleeve: '#e7c34a', head: HEAD.morion, weapon: W_.pike, armRest: 0.2, swing: -0.3,
        torso: c => { c.fillStyle = '#e7c34a'; for (let x = -4; x <= 4; x += 4) c.fillRect(x - 0.8, -33, 1.6, 16); } }); break;
      case 7: Object.assign(o, { body: '#33468a', legs: '#2a2a3a', boots: '#2a1a10', bootLen: 9, sleeve: '#2d3e7a', head: HEAD.hat(team), weapon: W_.musket, armRest: 0.05, swing: 0.1, belt: '#c8a040',
        torso: c => { line(c, -6, -33, 6, -18, 2.4, '#e8e0c8'); for (let y = -30; y < -19; y += 4) circ(c, 4, y, 0.9, '#e7c34a'); } }); break;
      case 9: Object.assign(o, { body: '#556b3a', legs: '#4a5a32', boots: '#2a2620', sleeve: '#4d6234', head: HEAD.beret(team), weapon: W_.knife, belt: '#2a2a20',
        torso: c => { for (const [x, y] of [[-3, -29], [3, -24], [-2, -21], [4, -31]]) ell(c, x, y, 2.4, 1.4, 0.5, '#3c4c28'); } }); break;
      case 10: Object.assign(o, { body: '#62704a', legs: '#4c583a', boots: '#2a2620', sleeve: '#5a6844', head: HEAD.combat, weapon: W_.rifle, armRest: 0.05, swing: 0.08, belt: '#3a3424',
        back: c => frr(c, -11, -33, 7, 13, 2.5, '#4a5434'), torso: c => { c.fillStyle = team; c.fillRect(-6.5, -31, 3, 3); } }); break;
      case 12: Object.assign(o, { skin: '#b0bacb', body: '#7c879d', legs: '#5d667c', boots: '#3a4050', sleeve: '#6c768c', head: HEAD.droid, weapon: W_.eblade, glove: '#3a4050',
        torso: c => { frr(c, -3, -30, 6, 8, 2, '#3a4050'); circ(c, 0, -26, 2, '#2fe0ff'); c.fillStyle = team; c.fillRect(-6.4, -20, 12.8, 2.2); } }); break;
      case 13: Object.assign(o, { body: '#e6e9f1', legs: '#a8b0c2', boots: '#5d667c', sleeve: '#d0d5e2', head: HEAD.visor(team), weapon: W_.plasma, armRest: 0.05, swing: 0.08, glove: '#5d667c',
        torso: c => { c.fillStyle = team; c.fillRect(-6.5, -31, 13, 3); frr(c, -4, -26, 8, 5, 2, '#b6bdcc'); } }); break;
    }
    person(ctx, o);
  }
  const UNIT_BOX = [-50, -96, 62, 10];
  function unitSprite(type, col, wf, af, scale) {
    return sprite(`u${type}.${col}.${wf}.${af}`, scale, UNIT_BOX, c => drawUnit(c, type, col, wf < 0 ? 0.6 : wf / 8 * Math.PI * 2, af / 6, wf >= 0));
  }

  // ---------- bases ----------
  // turret spots sit on the front face at these heights (logical units)
  const SLOT_Y = [54, 98, 142, 186];
  const SLOT_X = 50;
  function stones(ctx, x0, y0, x1, y1, R, base, dark) {
    for (let y = y1; y > y0; y -= 10) for (let x = x0 + ((y / 10) % 2) * 7; x < x1; x += 15) frr(ctx, x, y - 9, 13 + R() * 2, 8.5, 2, shade(base, Math.round((R() - 0.5) * 24)));
  }
  function baseStatic(ctx, age, side) {
    const team = TEAM[side], R = seeded(31 + age);
    if (age === 0) {
      ctx.fillStyle = '#7a6d62'; ctx.beginPath(); ctx.moveTo(-88, 0); ctx.quadraticCurveTo(-96, -150, -48, -205); ctx.quadraticCurveTo(-5, -232, 28, -196); ctx.quadraticCurveTo(64, -140, 60, 0); ctx.fill();
      for (let i = 0; i < 26; i++) { const a = R() * Math.PI, rr2 = 30 + R() * 60; ell(ctx, -15 + Math.cos(a) * rr2 * 0.9, -20 - Math.sin(a) * rr2 * 2, 9 + R() * 12, 7 + R() * 8, R(), shade('#7a6d62', Math.round((R() - 0.5) * 40))); }
      ctx.fillStyle = '#1e1410'; ctx.beginPath(); ctx.ellipse(-4, 0, 28, 52, 0, Math.PI, 0); ctx.fill();
      for (let i = 0; i < 7; i++) poly(ctx, [36 + i * 6, 0, 38.5 + i * 6, -30 - (i % 3) * 6, 41 + i * 6, 0], '#8a5f34');
      line(ctx, 34, -12, 78, -12, 3, '#6a4524');
      line(ctx, -66, 0, -66, -70, 3.4, '#6a4524'); ell(ctx, -66, -76, 7, 6, 0, '#efe6d2'); circ(ctx, -68.5, -77, 1.6, '#222'); circ(ctx, -63.5, -77, 1.6, '#222');
      line(ctx, 30, 0, 30, -48, 3.4, '#5a3a1a');
      line(ctx, -26, -214, -26, -262, 3, '#5a3a1a');
    } else if (age === 1) {
      ctx.fillStyle = '#9d9d94'; ctx.fillRect(-62, -200, 104, 200);
      stones(ctx, -62, -200, 42, 0, R, '#a3a39a');
      ctx.fillStyle = '#8f8f86'; ctx.fillRect(-90, -150, 32, 150); ctx.fillRect(36, -150, 34, 150);
      stones(ctx, -90, -150, -58, 0, R, '#93938a'); stones(ctx, 36, -150, 70, 0, R, '#93938a');
      for (let i = 0; i < 6; i++) frr(ctx, -62 + i * 18, -214, 12, 15, 1, '#9d9d94');
      for (const tx of [-90, 36]) for (let i = 0; i < 2; i++) frr(ctx, tx + i * 20, -163, 12, 14, 1, '#8f8f86');
      poly(ctx, [-94, -163, -74, -200, -54, -163], '#5a3a6a'); poly(ctx, [32, -163, 53, -200, 74, -163], '#5a3a6a');
      ctx.fillStyle = '#3a2412'; ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(-26, -44); ctx.arc(-6, -44, 20, Math.PI, 0); ctx.lineTo(14, 0); ctx.fill();
      ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 2; for (let x = -22; x < 14; x += 6) { ctx.beginPath(); ctx.moveTo(x, -58); ctx.lineTo(x, -6); ctx.stroke(); }
      for (let y = -50; y < 0; y += 8) { ctx.beginPath(); ctx.moveTo(-24, y); ctx.lineTo(12, y); ctx.stroke(); }
      for (const sx of [-40, -10, 18]) frr(ctx, sx, -150, 6, 18, 3, '#1a1610');
      frr(ctx, -46, -110, 20, 36, 2, team); frr(ctx, 8, -110, 20, 36, 2, team);
      poly(ctx, [-46, -74, -36, -66, -26, -74], team); poly(ctx, [8, -74, 18, -66, 28, -74], team);
      line(ctx, -10, -214, -10, -270, 3, '#4a3a2a');
    } else if (age === 2) {
      poly(ctx, [-98, 0, -86, -128, 60, -128, 74, 0], '#c2aa80');
      stones(ctx, -92, -128, 66, 0, R, '#c6ae86');
      frr(ctx, -96, -138, 168, 12, 2, '#a89068');
      for (let i = 0; i < 9; i++) frr(ctx, -94 + i * 19, -150, 12, 12, 1, '#c2aa80');
      ctx.fillStyle = '#b39a70'; ctx.fillRect(-50, -212, 64, 76);
      stones(ctx, -50, -212, 14, -136, R, '#b8a076');
      ctx.fillStyle = '#7a3a2a'; ctx.beginPath(); ctx.moveTo(-56, -212); ctx.quadraticCurveTo(-18, -262, 20, -212); ctx.fill();
      ctx.strokeStyle = '#5a2418'; ctx.lineWidth = 1.5; for (let i = -40; i < 12; i += 8) { ctx.beginPath(); ctx.moveTo(i, -212); ctx.quadraticCurveTo(-18, -250, -18 + (i + 18) * 0.2, -246); ctx.stroke(); }
      circ(ctx, -18, -188, 11, '#f0e6d0'); circ(ctx, -18, -188, 9, '#fff8e8'); line(ctx, -18, -188, -18, -195, 1.5, '#222'); line(ctx, -18, -188, -13, -186, 1.5, '#222');
      for (let i = 0; i < 4; i++) { circ(ctx, -66 + i * 34, -84, 7, '#2a2018'); frr(ctx, -66 + i * 34 - 1, -86, 14, 4, 2, '#333'); }
      ctx.fillStyle = '#3a2a1a'; ctx.beginPath(); ctx.moveTo(-24, 0); ctx.lineTo(-24, -38); ctx.arc(-6, -38, 18, Math.PI, 0); ctx.lineTo(12, 0); ctx.fill();
      frr(ctx, -80, -120, 14, 22, 2, team); frr(ctx, 46, -120, 14, 22, 2, team);
      line(ctx, -18, -252, -18, -290, 2.6, '#3a2a1a');
    } else if (age === 3) {
      poly(ctx, [-96, 0, -78, -206, 50, -206, 70, 0], '#8d8f88');
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.2; for (let y = -190; y < 0; y += 22) { ctx.beginPath(); ctx.moveTo(-94, y); ctx.lineTo(68, y); ctx.stroke(); }
      frr(ctx, -82, -218, 136, 14, 3, '#7a7c75');
      frr(ctx, -56, -170, 82, 10, 3, '#1c1c1a'); frr(ctx, -56, -110, 82, 10, 3, '#1c1c1a');
      frr(ctx, -24, -52, 40, 52, 3, '#3a3a36'); frr(ctx, -20, -48, 32, 44, 2, '#2a2a27');
      ctx.fillStyle = '#e8d040'; for (let i = 0; i < 4; i++) poly(ctx, [-24 + i * 10, -56, -18 + i * 10, -56, -24 + i * 10 + 10, -52, -24 + i * 10 + 4, -52], i % 2 ? '#e8d040' : '#222');
      for (let r = 0; r < 3; r++) for (let i = 0; i < 5 - r; i++) frr(ctx, 50 + i * 13 + r * 6, -10 - r * 9, 14, 9, 4, shade('#b9a876', (i + r) % 2 ? -12 : 0));
      ctx.fillStyle = 'rgba(70,90,50,0.55)'; for (let i = 0; i < 8; i++) ell(ctx, -70 + i * 17, -210, 12, 5, 0, i % 2 ? '#4a5a34' : '#5a6a40');
      frr(ctx, -90, -200, 12, 180, 2, team);
      line(ctx, -40, -218, -40, -252, 3, '#444'); line(ctx, 30, -218, 30, -284, 2, '#333');
    } else {
      poly(ctx, [-100, 0, -78, -52, 62, -52, 80, 0], '#2a2f48');
      frr(ctx, -84, -58, 152, 8, 3, '#3a4064');
      ctx.fillStyle = 'rgba(150,200,255,0.22)'; ctx.beginPath(); ctx.arc(-8, -52, 76, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(170,225,255,0.75)'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(-8, -52, 76, Math.PI, 0); ctx.stroke();
      ctx.lineWidth = 1; for (let a = 0.35; a < 3; a += 0.45) { ctx.beginPath(); ctx.moveTo(-8 + Math.cos(Math.PI + a) * 76, -52 + Math.sin(Math.PI + a) * 76); ctx.lineTo(-8, -52); ctx.stroke(); }
      frr(ctx, 34, -230, 14, 182, 4, '#3a4064'); frr(ctx, -74, -196, 12, 146, 4, '#3a4064');
      poly(ctx, [34, -230, 41, -262, 48, -230], '#4a5080'); poly(ctx, [-74, -196, -68, -222, -62, -196], '#4a5080');
      frr(ctx, 37, -220, 8, 4, 2, team); frr(ctx, 37, -190, 8, 4, 2, team); frr(ctx, -71, -180, 6, 4, 2, team);
      frr(ctx, -70, -8, 150, 4, 2, '#2fe0ff');
    }
  }
  const BASE_BOX = [-112, -300, 96, 8];
  function baseSprite(age, col, scale) { return sprite(`b${age}.${col}`, scale, BASE_BOX, c => baseStatic(c, age, col), { outline: 1.5 }); }
  // animated details drawn live on top of the cached base
  function baseLive(ctx, age, side, hpr, t, slots) {
    const team = TEAM[side];
    const flag = (x, y, len) => { ctx.fillStyle = team; ctx.beginPath(); ctx.moveTo(x, y); for (let i = 0; i <= 6; i++) ctx.lineTo(x + i * len / 6, y + Math.sin(t * 6 + i) * 1.8 + i * 0.3); for (let i = 6; i >= 0; i--) ctx.lineTo(x + i * len / 6, y + 16 + Math.sin(t * 6 + i) * 1.8 + i * 0.3); ctx.closePath(); ctx.fill(); };
    if (age === 0) {
      const fl = Math.sin(t * 15) * 3;
      poly(ctx, [24, -48, 30, -70 - fl, 36, -48], '#ff8a1a'); poly(ctx, [27, -48, 30, -60 - fl * 0.6, 33, -48], '#ffe060');
      flag(-26, -262, 30);
    } else if (age === 1) flag(-10, -270, 34);
    else if (age === 2) flag(-18, -290, 32);
    else if (age === 3) {
      rot(ctx, -40, -254, Math.sin(t * 0.9) * 0.7, c => { ell(c, 0, 0, 18, 6, 0, '#c8ccd2'); line(c, 0, 0, 0, -10, 1.6, '#888'); });
      circ(ctx, 30, -286, 3.2, (t * 1.5 % 1) < 0.5 ? '#ff3030' : '#5a1010');
    } else {
      const pulse = 0.6 + Math.sin(t * 3) * 0.3;
      ctx.shadowColor = team; ctx.shadowBlur = 24; circ(ctx, -8, -90, 18 * pulse + 8, team); ctx.shadowBlur = 0; circ(ctx, -8, -90, 8, '#fff');
      ctx.strokeStyle = team; ctx.globalAlpha = 0.7; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(41, -270 + Math.sin(t * 2) * 4, 20, 5, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      circ(ctx, 41, -264, 3, (t * 2 % 1) < 0.5 ? '#2fe0ff' : '#ff3df0');
    }
    // turret spots: platforms for unlocked spots, faint markers for locked ones
    for (let i = 0; i < 4; i++) {
      const y = -SLOT_Y[i];
      if (i < slots) { frr(ctx, SLOT_X - 16, y - 1, 34, 7, 2, INK); frr(ctx, SLOT_X - 15, y, 32, 5, 2, age === 4 ? '#4a5080' : age === 3 ? '#6a6c66' : '#7a5530'); }
      else { ctx.globalAlpha = 0.35; frr(ctx, SLOT_X - 13, y + 1, 26, 3, 1.5, INK); ctx.globalAlpha = 1; }
    }
    // damage: smoke and fire
    if (hpr < 0.6) {
      const n = hpr < 0.3 ? 5 : 3;
      for (let i = 0; i < n; i++) { const k = (t * 0.4 + i / n) % 1; circ(ctx, -40 + i * 22 + k * 14, -140 - k * 110, 8 + k * 22, `rgba(40,36,34,${0.5 * (1 - k)})`); }
      if (hpr < 0.3) for (const fx of [-36, 6]) { const f = Math.sin(t * 20 + fx) * 3; poly(ctx, [fx, -118, fx + 6, -146 - f, fx + 12, -118], '#ff7a20'); poly(ctx, [fx + 3, -118, fx + 6, -134 - f, fx + 9, -118], '#ffd040'); }
    }
  }

  // ---------- turrets ----------
  // mount (static) + gun (rotates with aim). type = age*3 + kind.
  function turretMount(ctx, type) {
    const age = Math.floor(type / 3);
    const wood = '#7a5530', iron = '#4a4a4a';
    if (age === 0) { line(ctx, -8, 0, -2, -12, 3, wood); line(ctx, 8, 0, 2, -12, 3, wood); circ(ctx, 0, -12, 3, '#5a3a1a'); }
    else if (age === 1) { frr(ctx, -11, -8, 22, 8, 2, wood); line(ctx, -9, 0, -9, -10, 3, '#5a3a1a'); line(ctx, 9, 0, 9, -10, 3, '#5a3a1a'); }
    else if (age === 2) { frr(ctx, -12, -6, 24, 6, 2, '#6a4222'); circ(ctx, -6, -2, 4, '#5a3a1a'); circ(ctx, 6, -2, 4, '#5a3a1a'); }
    else if (age === 3) { for (let i = 0; i < 3; i++) frr(ctx, -13 + i * 9, -7, 10, 7, 3, '#b9a876'); frr(ctx, -4, -14, 8, 8, 1, iron); }
    else { frr(ctx, -12, -6, 24, 6, 3, '#3a4064'); frr(ctx, -5, -14, 10, 9, 3, '#5a6278'); frr(ctx, -12, -2, 24, 2, 1, '#2fe0ff'); }
  }
  function turretGun(ctx, type, team) {
    const age = Math.floor(type / 3), kind = type % 3;
    switch (type) {
      case 0: line(ctx, -4, 0, 12, -4, 2.6, '#6b4423'); line(ctx, 12, -4, 16, 2, 1, '#5a3a1a'); circ(ctx, 16, 3, 2.6, '#8d8d86'); break;
      case 1: frr(ctx, -8, -3, 18, 6, 2, '#7a5530'); line(ctx, -10, -1, 22, -1, 2, '#8a6a3a'); poly(ctx, [21, -4, 28, -1, 21, 2], '#b8b2a4'); break;
      case 2: frr(ctx, -10, -3, 20, 6, 2, '#7a5530'); line(ctx, -6, 0, 16, -16, 3, '#6b4423'); frr(ctx, 12, -22, 10, 6, 3, '#5a3a1a'); circ(ctx, 17, -24, 5.5, '#8a7e70'); break;
      case 3: frr(ctx, -9, -2.5, 24, 5, 2, '#6b4423'); ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(10, 0, 9, -1.4, 1.4); ctx.stroke(); line(ctx, 12, -8.5, 12, 8.5, 0.8, '#eee'); break;
      case 4: frr(ctx, -12, -3, 34, 6, 2, '#7a5530'); ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = 3.4; ctx.beginPath(); ctx.arc(12, 0, 14, -1.4, 1.4); ctx.stroke(); line(ctx, 0, 0, 30, 0, 2, '#9a7a4a'); poly(ctx, [29, -3, 35, 0, 29, 3], '#c8ccd2'); break;
      case 5: frr(ctx, -10, -3, 20, 6, 2, '#7a5530'); line(ctx, -6, 0, 16, -14, 3, '#6b4423'); frr(ctx, 10, -22, 12, 9, 3, '#6a3a1a'); poly(ctx, [12, -22, 16, -32, 20, -22], '#ff8a1a'); break;
      case 6: frr(ctx, -6, -4, 24, 8, 3.5, '#b07a3a'); frr(ctx, 16, -5, 4, 10, 2, '#8a5a2a'); break;
      case 7: frr(ctx, -10, -4, 38, 8, 3.5, '#5a5a5a'); frr(ctx, 25, -5, 5, 10, 2, '#444'); frr(ctx, -6, -4, 3, 8, 1, team); break;
      case 8: frr(ctx, -8, -8, 20, 16, 7, '#3a3a3a'); frr(ctx, 8, -9, 5, 18, 2, '#2a2a2a'); break;
      case 9: frr(ctx, -10, -3.5, 34, 6, 1.5, '#2a2a2a'); frr(ctx, -12, -6, 14, 11, 3, '#3c4623'); for (let i = 0; i < 4; i++) frr(ctx, 6 + i * 4, -5, 1.6, 9, 0.5, '#111'); frr(ctx, -2, 4, 6, 7, 1, '#b8a040'); break;
      case 10: frr(ctx, -12, -2.5, 46, 4.4, 1.5, '#2a2a2a'); frr(ctx, -2, -8, 14, 4.5, 2, '#1a1a1a'); circ(ctx, 12, -6, 2.2, '#5ab0ff'); break;
      case 11: frr(ctx, -10, -10, 30, 20, 4, '#4e5c2d'); for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) circ(ctx, 20, -5 + r * 10, 3.6, '#1a1a1a'); frr(ctx, -8, -10, 4, 20, 1, team); break;
      case 12: frr(ctx, -10, -6, 30, 12, 5, '#5a6278'); frr(ctx, -4, -2, 18, 4, 2, team); circ(ctx, 22, 0, 3.4, '#9ff4ff'); break;
      case 13: frr(ctx, -12, -6, 46, 3, 1.5, '#6a7288'); frr(ctx, -12, 3, 46, 3, 1.5, '#6a7288'); frr(ctx, -12, -2, 40, 4, 2, '#ff3df0'); frr(ctx, -14, -8, 10, 16, 3, '#3a4064'); break;
      case 14: circ(ctx, 0, 0, 11, '#3a4064'); frr(ctx, 4, -6, 18, 12, 5, '#5a6278'); circ(ctx, 0, 0, 5, team); circ(ctx, 22, 0, 4, '#ffc0fb'); break;
    }
    if (kind === 2 && age === 0) { /* catapult is drawn above */ }
  }
  const TMOUNT_BOX = [-18, -20, 18, 4], TGUN_BOX = [-18, -36, 40, 16];
  function turretSprites(type, col, scale) {
    return {
      mount: sprite(`tm${type}`, scale, TMOUNT_BOX, c => turretMount(c, type)),
      gun: sprite(`tg${type}.${col}`, scale, TGUN_BOX, c => turretGun(c, type, TEAM[col])),
    };
  }

  // ---------- backgrounds (parallax layers) ----------
  const bgCache = new Map();
  const LAYERS = [0.12, 0.35, 0.65];   // far, mid, near scroll factors
  function hillPath(ctx, w, baseY, amp, freq, R, jag) {
    const ph = R() * 10, ph2 = R() * 10;
    ctx.beginPath(); ctx.moveTo(0, baseY + 800);
    for (let x = 0; x <= w + 8; x += 6) {
      let y = baseY - amp * (0.5 + 0.35 * Math.sin(x * freq + ph) + 0.15 * Math.sin(x * freq * 2.7 + ph2));
      if (jag) y -= Math.abs(Math.sin(x * freq * 5 + ph)) * amp * 0.35;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, baseY + 800); ctx.closePath();
  }
  function outlinedFill(ctx, color, s) { ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = 'rgba(20,12,8,0.35)'; ctx.lineWidth = Math.max(1, 1.2 * s); ctx.stroke(); }
  function tree(ctx, x, y, s, kind, c1, c2) {
    if (kind === 'palm') { line(ctx, x, y, x + 6 * s, y - 56 * s, 5 * s, '#5a3a20'); for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + (k - 2.5) * 0.55; ctx.strokeStyle = c1; ctx.lineWidth = 5 * s; ctx.beginPath(); ctx.moveTo(x + 6 * s, y - 56 * s); ctx.quadraticCurveTo(x + 6 * s + Math.cos(a) * 18 * s, y - 70 * s + Math.sin(a) * 6 * s, x + 6 * s + Math.cos(a) * 30 * s, y - 50 * s + Math.abs(Math.cos(a)) * 8 * s); ctx.stroke(); } }
    else if (kind === 'pine') { line(ctx, x, y, x, y - 14 * s, 4 * s, '#4a3220'); for (let k = 0; k < 3; k++) poly(ctx, [x - (20 - k * 5) * s, y - (10 + k * 14) * s, x, y - (40 + k * 14) * s, x + (20 - k * 5) * s, y - (10 + k * 14) * s], k % 2 ? c1 : c2); }
    else if (kind === 'cypress') { line(ctx, x, y, x, y - 8 * s, 3 * s, '#4a3220'); ell(ctx, x, y - 34 * s, 8 * s, 30 * s, 0, c1); }
    else { line(ctx, x, y, x, y - 26 * s, 5 * s, '#5a3a20'); circ(ctx, x, y - 38 * s, 16 * s, c1); circ(ctx, x - 10 * s, y - 30 * s, 11 * s, c2); circ(ctx, x + 11 * s, y - 31 * s, 12 * s, c2); }
  }
  function paintLayer(ctx, age, li, w, h, gy, s, R) {
    const T = (fn) => fn();
    if (li === 0) { // far
      if (age === 0) { ctx.fillStyle = '#9a5f4c'; hillPath(ctx, w, gy - 90 * s, 190 * s, 0.003 / s, R, true); outlinedFill(ctx, '#9a5f4c', s); const vx = w * 0.3; poly(ctx, [vx - 120 * s, gy - 60 * s, vx - 18 * s, gy - 330 * s, vx + 18 * s, gy - 330 * s, vx + 120 * s, gy - 60 * s], '#7e4436'); poly(ctx, [vx - 18 * s, gy - 330 * s, vx + 18 * s, gy - 330 * s, vx + 10 * s, gy - 300 * s, vx - 4 * s, gy - 312 * s, vx - 12 * s, gy - 296 * s], '#ff6a20'); }
      else if (age === 1) { hillPath(ctx, w, gy - 110 * s, 210 * s, 0.004 / s, R, true); outlinedFill(ctx, '#8aa2bc', s); ctx.save(); ctx.clip(); ctx.fillStyle = '#f4f8ff'; ctx.fillRect(0, 0, w, gy - 320 * s); ctx.restore(); }
      else if (age === 2) { hillPath(ctx, w, gy - 70 * s, 120 * s, 0.003 / s, R); outlinedFill(ctx, '#9a7aa0', s); for (let x = 60 * s; x < w; x += 420 * s) { const y = gy - 150 * s; ctx.fillStyle = '#8a6a90'; ctx.fillRect(x, y - 30 * s, 60 * s, 60 * s); ctx.beginPath(); ctx.arc(x + 30 * s, y - 30 * s, 26 * s, Math.PI, 0); ctx.fill(); ctx.fillRect(x + 27 * s, y - 76 * s, 6 * s, 22 * s); ctx.fillRect(x + 70 * s, y - 70 * s, 14 * s, 100 * s); } }
      else { const col = age === 3 ? '#5d6672' : '#221a4e'; let x = 0; while (x < w) { const bw = (34 + R() * 70) * s, bh = (80 + R() * 200) * s; ctx.fillStyle = col; ctx.fillRect(x, gy - 40 * s - bh, bw, bh + 60 * s); if (age === 4 && R() < 0.4) { ctx.fillRect(x + bw / 2 - 2 * s, gy - 40 * s - bh - 40 * s, 4 * s, 40 * s); circ(ctx, x + bw / 2, gy - 80 * s - bh, 3 * s, '#ff3df0'); } ctx.fillStyle = age === 4 ? (R() < 0.5 ? 'rgba(47,224,255,0.75)' : 'rgba(255,61,240,0.6)') : 'rgba(255,225,150,0.35)'; for (let wy = gy - 30 * s - bh + 10 * s; wy < gy - 50 * s; wy += 14 * s) for (let wx = x + 6 * s; wx < x + bw - 8 * s; wx += 11 * s) if (R() < (age === 4 ? 0.4 : 0.22)) ctx.fillRect(wx, wy, 4.5 * s, 6 * s); if (age === 3 && R() < 0.25) { ctx.fillStyle = col; ctx.fillRect(x + 6 * s, gy - 40 * s - bh - 50 * s, 10 * s, 50 * s); } x += bw + R() * 16 * s; } }
    } else if (li === 1) { // mid
      const cols = ['#7c8c38', '#4f8a3c', '#b09050', '#4f5646', '#1d2850'];
      hillPath(ctx, w, gy - 24 * s, 100 * s, 0.006 / s, R); outlinedFill(ctx, cols[age], s);
      for (let i = 0; i < w / (170 * s); i++) {
        const x = R() * w, y = gy - 30 * s - R() * 30 * s;
        if (age === 0) tree(ctx, x, y, s, 'palm', '#4f7a2a', '#3f6a22');
        else if (age === 1) { if (R() < 0.15) { ctx.fillStyle = '#7a8a96'; ctx.fillRect(x, y - 50 * s, 30 * s, 50 * s); for (let k = 0; k < 3; k++) ctx.fillRect(x + k * 11 * s, y - 58 * s, 7 * s, 8 * s); } else tree(ctx, x, y, s, 'pine', '#2f6a30', '#3a7a38'); }
        else if (age === 2) { ctx.strokeStyle = '#6a7a30'; ctx.lineWidth = 3 * s; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 60 * s, y - 6 * s); ctx.stroke(); if (R() < 0.3) { ctx.fillStyle = '#e8d8b8'; ctx.fillRect(x, y - 40 * s, 22 * s, 40 * s); poly(ctx, [x - 4 * s, y - 40 * s, x + 11 * s, y - 56 * s, x + 26 * s, y - 40 * s], '#a04a2a'); } }
        else if (age === 3) { ctx.fillStyle = '#3e443a'; ctx.fillRect(x, y - (30 + R() * 50) * s, (20 + R() * 30) * s, 90 * s); }
        else { ctx.fillStyle = '#2a3a6a'; ctx.fillRect(x, y - 70 * s, 8 * s, 80 * s); ell(ctx, x + 4 * s, y - 70 * s, 26 * s, 6 * s, 0, '#3a4a8a'); circ(ctx, x + 4 * s, y - 72 * s, 3 * s, '#2fe0ff'); }
      }
    } else { // near
      const cols = ['#5d6a26', '#3a6a2c', '#8a6a3a', '#3c4234', '#141c38'];
      hillPath(ctx, w, gy + 8 * s, 30 * s, 0.014 / s, R); outlinedFill(ctx, cols[age], s);
      for (let i = 0; i < w / (120 * s); i++) {
        const x = R() * w, y = gy + 4 * s;
        if (age === 0) { if (R() < 0.5) tree(ctx, x, y, s * 0.8, 'palm', '#5a8a2a', '#4a7a22'); else ell(ctx, x, y - 6 * s, 16 * s, 10 * s, 0, '#7a6d62'); }
        else if (age === 1) tree(ctx, x, y, s * 0.9, R() < 0.5 ? 'pine' : 'oak', '#2a5a26', '#3a6e30');
        else if (age === 2) tree(ctx, x, y, s, 'cypress', '#2e4a22', '#2e4a22');
        else if (age === 3) { line(ctx, x, y, x, y - 70 * s, 3 * s, '#3a2e22'); line(ctx, x - 12 * s, y - 62 * s, x + 12 * s, y - 62 * s, 2 * s, '#3a2e22'); }
        else { frr(ctx, x, y - 50 * s, 10 * s, 50 * s, 3 * s, '#2a3460'); circ(ctx, x + 5 * s, y - 52 * s, 4 * s, R() < 0.5 ? '#2fe0ff' : '#ff3df0'); }
      }
      if (age === 3) { ctx.strokeStyle = '#2a2a24'; ctx.lineWidth = 1.2 * s; ctx.beginPath(); for (let x = 0; x < w; x += 10 * s) { ctx.moveTo(x, gy - 54 * s); ctx.lineTo(x + 5 * s, gy - 58 * s); ctx.lineTo(x + 10 * s, gy - 54 * s); } ctx.stroke(); }
    }
    T(() => 0);
  }
  const SKY = [['#ff9a5a', '#ffe1a6'], ['#4f9fe0', '#dff2ff'], ['#5a3f8e', '#ffb47a'], ['#68747f', '#c8ced5'], ['#06061c', '#3a1a5c']];
  const GROUND = [['#7a5a32', '#a3803e', '#5e4426'], ['#5d7a2e', '#7fae3c', '#4a5f24'], ['#9a7a4a', '#c7a25c', '#7a5e36'], ['#4b4a42', '#6a685c', '#3a3932'], ['#17172e', '#2fe0ff', '#10101f']];
  function bgLayers(age, W, H, gy, s, worldPx) {
    const key = [age, W, H, Math.round(gy), s.toFixed(4)].join(':');
    let L = bgCache.get(key);
    if (L) return L;
    if (bgCache.size > 6) bgCache.clear();
    const maxCam = Math.max(0, worldPx - W);
    L = { sky: makeCanvas(W, Math.ceil(gy + 40 * s)), layers: [], ground: null };
    const sc = L.sky.getContext('2d');
    const g = sc.createLinearGradient(0, 0, 0, gy); g.addColorStop(0, SKY[age][0]); g.addColorStop(1, SKY[age][1]);
    sc.fillStyle = g; sc.fillRect(0, 0, W, L.sky.height);
    const R = seeded(77 + age);
    if (age === 0) { sc.shadowColor = '#fff3c0'; sc.shadowBlur = 40 * s; circ(sc, W * 0.76, gy * 0.32, 52 * s, '#fff0b0'); sc.shadowBlur = 0; }
    else if (age === 1) circ(sc, W * 0.18, gy * 0.24, 40 * s, '#fffbe0');
    else if (age === 2) { sc.shadowColor = '#ffd890'; sc.shadowBlur = 50 * s; circ(sc, W * 0.55, gy * 0.84, 90 * s, '#ffcf80'); sc.shadowBlur = 0; }
    else if (age === 4) { for (let i = 0; i < 220; i++) circ(sc, R() * W, R() * gy * 0.85, R() * 1.5 * s + 0.4, `rgba(255,255,255,${0.3 + R() * 0.7})`); circ(sc, W * 0.82, gy * 0.24, 64 * s, '#3b2a7a'); circ(sc, W * 0.84, gy * 0.22, 56 * s, '#5a3fa8'); sc.strokeStyle = 'rgba(255,61,240,0.5)'; sc.lineWidth = 3 * s; sc.beginPath(); sc.ellipse(W * 0.82, gy * 0.24, 100 * s, 18 * s, -0.2, 0, Math.PI * 2); sc.stroke(); }
    LAYERS.forEach((f, li) => {
      const w = Math.ceil(W + maxCam * f + 4);
      const c = makeCanvas(w, Math.ceil(H)); const cx = c.getContext('2d');
      paintLayer(cx, age, li, w, H, gy, s, seeded(101 + age * 7 + li));
      L.layers.push({ c, f });
    });
    // ground strip in world space
    const gw = Math.ceil(Math.max(worldPx, W) + 4), gh = Math.ceil(H - gy + 2);
    const gc = makeCanvas(gw, gh), gx = gc.getContext('2d');
    const G = GROUND[age];
    gx.fillStyle = G[0]; gx.fillRect(0, 0, gw, gh);
    const gg = gx.createLinearGradient(0, 0, 0, gh); gg.addColorStop(0, 'rgba(0,0,0,0)'); gg.addColorStop(1, 'rgba(0,0,0,0.35)'); gx.fillStyle = gg; gx.fillRect(0, 0, gw, gh);
    gx.fillStyle = G[1]; gx.fillRect(0, 0, gw, Math.max(3, 7 * s));
    const R2 = seeded(500 + age);
    if (age === 4) { gx.fillStyle = 'rgba(47,224,255,0.18)'; for (let x = 0; x < gw; x += 46 * s) gx.fillRect(x, 8 * s, 1.5 * s, gh); gx.fillRect(0, 22 * s, gw, 1.2 * s); }
    else {
      for (let x = 0; x < gw; x += 5 * s) { gx.fillStyle = R2() < 0.5 ? G[1] : shade(G[1], -20); gx.fillRect(x, 0, 3 * s, (7 + R2() * 6) * s); }
      for (let i = 0; i < gw / (20 * s); i++) { const x = R2() * gw, y = (12 + R2() * (gh / s - 16)) * s; ell(gx, x, y, (3 + R2() * 6) * s, (1.5 + R2() * 2.5) * s, 0, R2() < 0.5 ? G[2] : shade(G[0], 18)); }
      if (age === 0) for (let i = 0; i < gw / (260 * s); i++) { const x = R2() * gw, y = (20 + R2() * 20) * s; line(gx, x, y, x + 12 * s, y - 2 * s, 2.4 * s, '#efe6d2'); circ(gx, x, y, 2.4 * s, '#efe6d2'); circ(gx, x + 12 * s, y - 2 * s, 2.4 * s, '#efe6d2'); }
      if (age === 3) for (let i = 0; i < gw / (300 * s); i++) { const x = R2() * gw; ell(gx, x, 22 * s, 26 * s, 7 * s, 0, '#34332d'); ell(gx, x, 21 * s, 20 * s, 4.5 * s, 0, '#2a2924'); }
      if (age === 1 || age === 2) for (let i = 0; i < gw / (40 * s); i++) circ(gx, R2() * gw, (14 + R2() * 30) * s, 1.6 * s, age === 1 ? (R2() < 0.5 ? '#ffe060' : '#ff8ab0') : '#e8d8a8');
    }
    L.ground = gc;
    bgCache.set(key, L);
    return L;
  }
  function background(ctx, age, W, H, gy, s, camPx, worldPx, t) {
    const L = bgLayers(age, W, H, gy, s, worldPx);
    ctx.drawImage(L.sky, 0, 0);
    // clouds (slow parallax)
    const cloud = ['rgba(255,240,220,0.6)', 'rgba(255,255,255,0.85)', 'rgba(255,215,190,0.6)', 'rgba(220,225,230,0.75)', 'rgba(140,90,220,0.25)'][age];
    ctx.fillStyle = cloud;
    for (let i = 0; i < 6; i++) {
      const span = W + 400 * s;
      const x = ((i * 523 + t * (5 + i * 2) * s - camPx * 0.05) % span + span) % span - 200 * s;
      const y = gy * (0.1 + 0.09 * i);
      for (const [ex, ey, rx, ry] of [[0, 0, 64, 15], [34, -9, 36, 13], [-30, -4, 28, 10]]) { ctx.beginPath(); ctx.ellipse(x + ex * s, y + ey * s, rx * s, ry * s, 0, 0, Math.PI * 2); ctx.fill(); }
    }
    L.layers.forEach((ly, i) => {
      const off = -camPx * ly.f;
      ctx.drawImage(ly.c, Math.round(off), 0);
      if (i === 0 && age === 0) { // volcano smoke
        const vx = ly.c.width * 0.3 + off;
        for (let k = 0; k < 7; k++) { const q = (t * 0.12 + k / 7) % 1; circ(ctx, vx + q * 60 * s, gy - 330 * s - q * 150 * s, (10 + q * 34) * s, `rgba(70,55,55,${0.4 * (1 - q)})`); }
      }
    });
    ctx.drawImage(L.ground, Math.round(-camPx), Math.round(gy));
  }

  // ---------- projectiles / fx ----------
  const PROJ = {
    stone: c => circ(c, 0, 0, 3, '#8d8d86'),
    rock: c => { circ(c, 0, 0, 6.5, '#7a6d62'); circ(c, -2, -2, 2.4, '#9a8d82'); },
    spear: c => { line(c, -16, 0, 10, 0, 2, '#7a5530'); poly(c, [9, -3, 17, 0, 9, 3], '#c8c2b4'); },
    arrow: c => { line(c, -10, 0, 8, 0, 1.6, '#a07a40'); poly(c, [8, -2.8, 13, 0, 8, 2.8], '#ddd'); poly(c, [-10, 0, -13, -2.5, -8, 0, -13, 2.5], '#e8e0c8'); },
    bolt: c => { line(c, -14, 0, 12, 0, 2.6, '#8a6a3a'); poly(c, [11, -4, 19, 0, 11, 4], '#c8ccd2'); },
    firepot: c => { circ(c, 0, 0, 6, '#6a3a1a'); poly(c, [-4, -4, 0, -14, 4, -4], '#ff8a1a'); poly(c, [-2, -4, 0, -9, 2, -4], '#ffe060'); },
    ball: c => { circ(c, 0, 0, 4.4, '#222'); circ(c, -1.5, -1.5, 1.2, '#555'); },
    bullet: c => line(c, -12, 0, 4, 0, 1.8, 'rgba(255,230,140,0.95)'),
    shell: c => { frr(c, -6, -3, 12, 6, 3, '#3a3a2a'); },
    rocket: c => { frr(c, -8, -2.5, 16, 5, 2.5, '#5a6040'); poly(c, [8, -2.5, 13, 0, 8, 2.5], '#c8402a'); poly(c, [-8, -2, -16, 0, -8, 2], '#ffb040'); },
    laser: (c, team) => { c.shadowColor = team; c.shadowBlur = 10; line(c, -14, 0, 8, 0, 3, '#fff'); c.shadowBlur = 0; },
    rail: (c, team) => { c.shadowColor = '#ff3df0'; c.shadowBlur = 12; line(c, -40, 0, 10, 0, 2.6, '#ffd0fb'); c.shadowBlur = 0; },
    plasma: (c, team) => { c.shadowColor = team; c.shadowBlur = 14; circ(c, 0, 0, 6, team); circ(c, 0, 0, 3, '#fff'); c.shadowBlur = 0; },
  };
  // shot style for a unit type, or a turret type (100 + turret type)
  function shotStyle(type) {
    if (type >= 100) {
      return [
        { p: 'stone', t: 0.45, arc: 30 }, { p: 'spear', t: 0.4, arc: 12 }, { p: 'rock', t: 0.75, arc: 80, boom: true },
        { p: 'arrow', t: 0.32, arc: 8 }, { p: 'bolt', t: 0.32, arc: 6 }, { p: 'firepot', t: 0.7, arc: 70, boom: true },
        { p: 'ball', t: 0.35, arc: 12, flash: true }, { p: 'ball', t: 0.3, arc: 6, flash: true }, { p: 'shell', t: 0.8, arc: 110, boom: true, flash: true },
        { p: 'bullet', t: 0.12, arc: 0, flash: true }, { p: 'bullet', t: 0.1, arc: 0, flash: true }, { p: 'rocket', t: 0.5, arc: 25, boom: true },
        { p: 'laser', t: 0.14, arc: 0 }, { p: 'rail', t: 0.1, arc: 0 }, { p: 'plasma', t: 0.6, arc: 60, boom: true },
      ][type - 100];
    }
    switch (type) {
      case 1: return { p: 'stone', t: 0.45, arc: 35 };
      case 4: return { p: 'arrow', t: 0.4, arc: 25 };
      case 7: return { p: 'bullet', t: 0.12, arc: 0, flash: true };
      case 8: return { p: 'ball', t: 0.5, arc: 30, boom: true, flash: true };
      case 10: return { p: 'bullet', t: 0.1, arc: 0, flash: true };
      case 11: return { p: 'shell', t: 0.25, arc: 6, boom: true, flash: true };
      case 13: return { p: 'laser', t: 0.15, arc: 0 };
      case 14: return { p: 'laser', t: 0.12, arc: 0, boom: true };
      default: return null;
    }
  }
  function explosion(ctx, x, y, r, k, age) {
    const cols = [['#ffcf6a', '#ff6a2a'], ['#ffe08a', '#d07a2a'], ['#fff0b0', '#ff8a30'], ['#ffe9a0', '#ff5a1a'], ['#d0f8ff', '#ff3df0']][age || 0];
    ctx.globalAlpha = Math.max(0, 1 - k);
    circ(ctx, x, y, r * (0.4 + k), cols[1]); circ(ctx, x, y, r * (0.25 + k * 0.6), cols[0]);
    ctx.globalAlpha = Math.max(0, 0.6 - k);
    circ(ctx, x, y - r * k, r * (0.5 + k * 1.2), 'rgba(60,60,60,0.6)');
    ctx.globalAlpha = 1;
  }
  function specialFaller(ctx, age, team) {
    if (age === 0) { ctx.fillStyle = 'rgba(255,140,40,0.55)'; ctx.beginPath(); ctx.moveTo(-7, -5); ctx.lineTo(32, -46); ctx.lineTo(7, 5); ctx.fill(); circ(ctx, 0, 0, 10.5, '#5a4030'); circ(ctx, -2, -2, 6, '#ff8a3a'); }
    else if (age === 1) { ctx.save(); ctx.rotate(1.35); PROJ.arrow(ctx); ctx.restore(); }
    else if (age === 2) { circ(ctx, 0, 0, 7, '#1e1e1e'); ctx.fillStyle = 'rgba(80,80,80,0.4)'; ctx.fillRect(-1.5, -30, 3, 24); }
    else if (age === 3) { frr(ctx, -4, -11, 8, 19, 4, '#2f3a26'); frr(ctx, -6, -13, 12, 3.4, 1, '#555'); }
    else { ctx.shadowColor = team; ctx.shadowBlur = 12; circ(ctx, 0, 0, 4, '#fff'); ctx.shadowBlur = 0; }
  }
  function plane(ctx, team) {
    frr(ctx, -34, -7, 68, 14, 7, '#4b5a3a');
    poly(ctx, [-6, 0, -20, -30, -9, -30, 12, 0], '#55663f'); poly(ctx, [-6, 0, -20, 26, -9, 26, 12, 0], '#55663f');
    poly(ctx, [-32, -2, -42, -16, -34, -16, -24, -2], '#55663f');
    circ(ctx, 0, -2, 3.4, team); frr(ctx, 20, -6, 8, 5, 2, '#9ad');
  }

  // ---------- HUD icons ----------
  function iconCanvas(size, drawSprite) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = makeCanvas(size * dpr, size * dpr);
    drawSprite(c.getContext('2d'), dpr);
    return c;
  }
  function unitIcon(type, side, size) {
    const kind = type % 3;
    return iconCanvas(size, (ctx, dpr) => {
      const sc = (kind === 2 ? size / 80 : size / 56) * dpr;
      const spr = sprite(`icon-u${type}.${side}.${sc.toFixed(3)}`, sc, UNIT_BOX, c => drawUnit(c, type, side, 0.6, 0, false));
      ctx.drawImage(spr.canvas, size * dpr / 2 - spr.ox + (kind === 2 ? -2 : -3) * sc, size * dpr - 3 * dpr - spr.oy);
    });
  }
  function turretIcon(type, side, size) {
    return iconCanvas(size, (ctx, dpr) => {
      const sc = size / 46 * dpr;
      const m = sprite(`icon-tm${type}.${sc.toFixed(3)}`, sc, TMOUNT_BOX, c => turretMount(c, type));
      const g = sprite(`icon-tg${type}.${side}.${sc.toFixed(3)}`, sc, TGUN_BOX, c => turretGun(c, type, TEAM[side]));
      const x = size * dpr * 0.4, y = size * dpr * 0.82;
      ctx.drawImage(m.canvas, x - m.ox, y - m.oy);
      ctx.drawImage(g.canvas, x - g.ox, y - 12 * sc - g.oy);
    });
  }

  window.EraArt = {
    TEAM, TEAM_DARK, TEAM_LIGHT, PAL, SLOT_Y, SLOT_X, background, drawUnit, unitSprite, baseSprite, baseLive, turretSprites, blit,
    PROJ, shotStyle, explosion, specialFaller, plane, unitIcon, turretIcon, circ, line, rr,
  };
})();
