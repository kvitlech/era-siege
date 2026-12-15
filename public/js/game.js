/* Era Siege — game view: zoomed scrolling camera, snapshot interpolation,
 * sprite rendering, effects, minimap, HUD and input. Used for online matches
 * (server snapshots), vs AI (local snapshots) and the lobby demo. */
(function () {
  'use strict';
  const S = window.EraSim, A = window.EraArt, AU = window.EraAudio;
  const TICK_MS = 1000 / S.TICK_RATE;
  const INTERP_MS = 110;
  const U = 1.25;   // unit sprite scale vs world scale
  const B = 1.15;   // base / turret sprite scale
  const VIEW_L = -140, VIEW_R = S.WORLD_W + 140;   // scrollable world range
  const HEIGHT = [50, 50, 66, 52, 50, 66, 54, 52, 40, 52, 50, 44, 52, 52, 78];
  const EMOTES = { gg: '👍 GG', lol: '😂 LOL', wow: '😮 WOW', attack: '⚔️ Attack!', defend: '🛡️ Defend!', hi: '👋 Hi!' };

  function $(id) { return document.getElementById(id); }
  function fmtTime(sec) { sec = Math.max(0, Math.floor(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  function fmtNum(n) { return n >= 100000 ? Math.round(n / 1000) + 'k' : n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(Math.floor(n)); }

  class GameView {
    constructor(opts) {
      this.canvas = opts.canvas;
      this.ctx = this.canvas.getContext('2d');
      this.side = opts.side == null ? 0 : opts.side;
      this.names = opts.names || ['You', 'Enemy'];
      this.mode = opts.mode || 'online';      // online | ai | demo
      this.onInput = opts.onInput || (() => {});
      this.hud = this.mode !== 'demo';
      this.flip = this.side === 1 && this.mode !== 'demo';
      this.snaps = [];
      this.latest = null;
      this.offset = null;
      this.processed = -1;
      this.fx = [];
      this.texts = [];
      this.anim = new Map();
      this.tKick = [[0, 0, 0, 0], [0, 0, 0, 0]];
      this.shake = [0, 0];
      this.lastAge = -1;
      this.running = true;
      this.hudDirty = 0;
      this.cam = VIEW_L;
      this.speed = 1;   // vs AI can run at 2x
      this.keys = new Set();
      this.layout();
      this._resize = () => this.layout();
      window.addEventListener('resize', this._resize);
      this.bindPointer();
      if (this.hud) this.bindHud();
      this._raf = requestAnimationFrame(() => this.frame());
    }

    destroy() {
      this.running = false;
      cancelAnimationFrame(this._raf);
      window.removeEventListener('resize', this._resize);
      if (this._key) { window.removeEventListener('keydown', this._key); window.removeEventListener('keyup', this._keyup); window.removeEventListener('blur', this._blur); }
      if (this._unbind) this._unbind();
      if (this._unptr) this._unptr();
    }

    layout() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = this.canvas.getBoundingClientRect();
      const w = Math.max(320, r.width || window.innerWidth), h = Math.max(200, r.height || window.innerHeight);
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      this.dpr = dpr;
      const W = this.canvas.width, H = this.canvas.height;
      const bottom = this.hud ? (($('hudBottom') && $('hudBottom').offsetHeight) || 110) : 0;
      const top = this.hud ? (($('hudTop') && $('hudTop').offsetHeight) || 56) + 26 : 0;
      this.top = top * dpr;
      this.gy = H - (bottom + (this.hud ? 34 : 60)) * dpr;
      const fitH = (this.gy - this.top) / 300;
      this.s = this.mode === 'demo' ? Math.min(fitH * 1.1, W / 1000) : Math.min(fitH, W / 760);
      this.s = Math.max(this.s, 0.2);
      this.clampCam();
    }
    viewW() { return this.canvas.width / this.s; }
    clampCam() {
      const vw = this.viewW(), max = VIEW_R - vw;
      if (max <= VIEW_L) this.cam = (VIEW_L + VIEW_R - vw) / 2;
      else this.cam = Math.max(VIEW_L, Math.min(max, this.cam));
    }
    // Player 2 sees a mirrored lane so everyone plays from the left in blue.
    fx_(x) { return this.flip ? S.WORLD_W - x : x; }
    wx(x) { return (this.fx_(x) - this.cam) * this.s; }
    dir(side) { return S.DIR[side] * (this.flip ? -1 : 1); }
    col(side) { return this.flip ? 1 - side : side; }
    minimapRect() {
      const W = this.canvas.width, d = this.dpr, w = Math.min(W * 0.46, 520 * d);
      return { x: (W - w) / 2, y: this.top - 20 * d, w, h: 12 * d };
    }

    // ---------- camera input: drag, wheel, minimap ----------
    bindPointer() {
      const cv = this.canvas;
      let drag = null;
      const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * this.dpr, (e.clientY - r.top) * this.dpr]; };
      const inMini = (x, y) => { if (!this.hud) return false; const m = this.minimapRect(); return x >= m.x - 6 && x <= m.x + m.w + 6 && y >= m.y - 10 && y <= m.y + m.h + 10; };
      const miniTo = (x) => { const m = this.minimapRect(); const k = Math.max(0, Math.min(1, (x - m.x) / m.w)); this.cam = VIEW_L + k * (VIEW_R - VIEW_L) - this.viewW() / 2; this.clampCam(); };
      const down = (e) => {
        if (this.mode === 'demo') return;
        const [x, y] = pos(e);
        if (inMini(x, y)) { drag = { mini: true }; miniTo(x); } else drag = { x, cam: this.cam };
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      };
      const move = (e) => {
        if (!drag) return;
        const [x] = pos(e);
        if (drag.mini) miniTo(x); else { this.cam = drag.cam - (x - drag.x) / this.s; this.clampCam(); }
      };
      const up = () => { drag = null; };
      const wheel = (e) => { if (this.mode === 'demo') return; e.preventDefault(); this.cam += ((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * this.dpr) / this.s; this.clampCam(); };
      cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move);
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', wheel, { passive: false });
      this._unptr = () => { cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.removeEventListener('wheel', wheel); };
    }

    setSpeed(sp) { this.speed = sp; this.offset = null; }

    // ---------- snapshots ----------
    push(snap) {
      const now = performance.now() * this.speed;
      const sample = snap.t * TICK_MS - now;
      if (this.offset === null || sample < this.offset - 400) this.offset = sample;
      else this.offset += (sample - this.offset) * (sample > this.offset ? 0.5 : 0.05);
      this.snaps.push(snap);
      if (this.snaps.length > 40) this.snaps.splice(0, this.snaps.length - 40);
      this.latest = snap;
      if (this.processed < 0) this.processed = snap.t - 1;
      this.hudDirty = 1;
      if (snap.o) this.flushEvents(snap.t);
    }
    reset(snap) { this.snaps = []; this.offset = null; this.processed = -1; this.anim.clear(); this.fx = []; if (snap) this.push(snap); }
    renderTick(now) {
      if (!this.latest) return 0;
      let rt = (now * this.speed + this.offset - INTERP_MS) / TICK_MS;
      if (rt > this.latest.t) rt = this.latest.t;
      if (rt < this.snaps[0].t) rt = this.snaps[0].t;
      return rt;
    }
    flushEvents(upto) {
      for (const sn of this.snaps) {
        if (sn.t <= this.processed || sn.t > upto) continue;
        for (const e of sn.e) this.event(e, sn);
        this.processed = sn.t;
      }
    }

    // ---------- events -> fx & sound ----------
    event(e, sn) {
      const me = this.side, now = performance.now();
      const sfx = this.mode === 'demo' ? null : AU.sfx;
      switch (e[0]) {
        case 'spawn': if (sfx && e[1] === me) sfx.spawn(); break;
        case 'die': {
          const [, side, type, x] = e;
          for (let i = 0; i < 9; i++) this.fx.push({ k: 'part', x, y: -24, vx: (Math.random() - 0.5) * 110, vy: -70 - Math.random() * 90, t0: now, life: 650, c: this.col(side) === 0 ? '#7ab8ff' : '#ff8a8a' });
          if (side !== me && this.mode !== 'demo') {
            this.texts.push({ x, y: -HEIGHT[type] * U - 14, txt: '+' + Math.round(S.killGold(S.UNIT_STATS[type])), t0: now, c: '#ffd84a' });
            if (sfx) sfx.coin();
          } else if (sfx) sfx.die();
          break;
        }
        case 'shot': {
          const [, side, type, ux, tx] = e;
          let best = null, bd = 30;
          for (const u of sn.u) if (u[1] === side && u[2] === type) { const d = Math.abs(u[3] - ux); if (d < bd) { bd = d; best = u; } }
          if (best) this.animOf(best[0]).atk = now;
          const st = A.shotStyle(type), age = Math.floor(type / 3), hy = (type % 3 === 2 ? -26 : -32) * U;
          if (st) {
            this.fx.push({ k: 'proj', p: st.p, x0: ux + S.DIR[side] * 18, y0: hy, x1: tx, y1: -28, t0: now, life: st.t * 1000 / this.speed, arc: st.arc, side, boom: st.boom, age });
            if (st.flash) this.fx.push({ k: 'flash', x: ux + S.DIR[side] * 30, y: hy, t0: now, life: 80 });
            if (sfx) sfx.shoot(age);
          } else {
            this.fx.push({ k: 'spark', x: tx - S.DIR[side] * 10, y: -32, t0: now + 80, life: 160 });
            if (sfx && Math.random() < 0.5) sfx.hit(type % 3 === 2);
          }
          break;
        }
        case 'tshot': {
          const [, side, slot, ttype, tx] = e;
          this.tKick[side][slot] = now;
          const st = A.shotStyle(100 + ttype), p = this.turretPos(side, slot);
          this.fx.push({ k: 'proj', p: st.p, x0: p.x + S.DIR[side] * 20, y0: p.y - 14, x1: tx, y1: -26, t0: now, life: (st.t * 1000 + Math.abs(tx - p.x) * 0.35) / this.speed, arc: st.arc, side, boom: st.boom, age: Math.floor(ttype / 3) });
          if (st.flash) this.fx.push({ k: 'flash', x: p.x + S.DIR[side] * 30, y: p.y - 14, t0: now, life: 80 });
          if (sfx) sfx.shoot(Math.floor(ttype / 3));
          break;
        }
        case 'boom': {
          const [, , age, x] = e;
          this.fx.push({ k: 'boom', x, y: -6, r: 30, t0: now, life: 520, age });
          for (let i = 0; i < 7; i++) this.fx.push({ k: 'part', x, y: -4, vx: (Math.random() - 0.5) * 170, vy: -90 - Math.random() * 130, t0: now, life: 720, c: '#5a4a3a' });
          if (sfx && Math.random() < 0.6) sfx.boom(age >= 2);
          break;
        }
        case 'bhit': this.shake[e[1]] = now; if (sfx && Math.random() < 0.15) sfx.baseHit(); break;
        case 'evolve': {
          const [, side, age] = e;
          if (this.mode === 'demo') break;
          if (side === me) { if (sfx) sfx.evolve(); this.banner(S.AGES[age] + '!', 'New units, new turrets and a stronger base.'); }
          else this.banner('Enemy evolved', 'They reached the ' + S.AGES[age] + '.', true);
          this.fx.push({ k: 'ring', x: S.BASE_X[side], y: -120, t0: now, life: 900, c: A.TEAM[this.col(side)] });
          break;
        }
        case 'special': {
          const [, side, age] = e;
          if (this.mode === 'demo') break;
          if (sfx) sfx.special(age);
          this.banner(S.SPECIAL_NAMES[age], side === me ? 'Incoming on the enemy!' : 'Enemy special — brace!', side !== me);
          break;
        }
        case 'tbuy': case 'tsell': case 'slot': if (sfx && e[1] === me) sfx.click(); break;
        case 'overtime': if (this.mode !== 'demo') this.banner('Siege Storm', 'Both bases are crumbling. Push into their half!', true); break;
      }
    }
    animOf(id) { let a = this.anim.get(id); if (!a) { a = { ph: Math.random() * 6, atk: 0, x: null }; this.anim.set(id, a); } return a; }
    turretPos(side, slot) { return { x: S.BASE_X[side] + S.DIR[side] * A.SLOT_X * B, y: -A.SLOT_Y[slot] * B }; }

    banner(title, sub, warn) {
      if (!this.hud) return;
      const b = $('banner');
      b.innerHTML = '';
      const h = document.createElement('div'); h.className = 'bt'; h.textContent = title;
      const p = document.createElement('div'); p.className = 'bs'; p.textContent = sub || '';
      b.append(h, p);
      b.className = 'show' + (warn ? ' warn' : '');
      clearTimeout(this._bt);
      this._bt = setTimeout(() => { b.className = ''; }, 2600);
    }

    // ---------- frame ----------
    frame() {
      if (!this.running) return;
      this._raf = requestAnimationFrame(() => this.frame());
      const now = performance.now();
      const dt = Math.min(0.05, (now - (this._last || now)) / 1000);
      this._last = now;
      const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height, s = this.s, gy = this.gy;
      if (this.mode === 'demo') { const span = Math.max(0, VIEW_R - VIEW_L - this.viewW()); this.cam = VIEW_L + span * (0.5 - 0.5 * Math.cos(now / 1000 * 0.06)); }
      else if (this.keys.size) {
        let v = 0;
        if (this.keys.has('arrowleft') || this.keys.has('a')) v -= 1;
        if (this.keys.has('arrowright') || this.keys.has('d')) v += 1;
        if (v) { this.cam += v * 900 * dt; this.clampCam(); }
      }
      const L = this.latest;
      const rt = this.renderTick(now);
      if (L) this.flushEvents(Math.floor(rt));
      const myAge = L ? L.p[this.side].a : 0;
      if (myAge !== this.lastAge) {
        this.lastAge = myAge;
        if (this.hud) { document.documentElement.style.setProperty('--age', A.PAL[myAge].ui); this.buildUnitButtons(myAge); }
        if (this.mode !== 'demo') AU.setMusicAge(myAge);
      }
      const t = now / 1000;
      A.background(ctx, myAge, W, H, gy, s, (this.cam - VIEW_L) * s, (VIEW_R - VIEW_L) * s, t);
      if (!L) return;

      let a = this.snaps[0], b = a;
      for (let i = 0; i < this.snaps.length; i++) {
        if (this.snaps[i].t <= rt) a = this.snaps[i];
        if (this.snaps[i].t >= rt) { b = this.snaps[i]; break; }
        b = this.snaps[i];
      }
      const alpha = b.t > a.t ? (rt - a.t) / (b.t - a.t) : 1;
      if (!a._m) { a._m = new Map(); for (const u of a.u) a._m.set(u[0], u); }

      // bases + turrets
      for (let side = 0; side < 2; side++) {
        const P = b.p[side], dirS = this.dir(side), col = this.col(side);
        const sh = now - this.shake[side] < 120 ? (Math.random() - 0.5) * 3 * s : 0;
        const bx = this.wx(S.BASE_X[side]) + sh;
        if (bx < -400 * s || bx > W + 400 * s) continue;
        A.blit(ctx, A.baseSprite(P.a, col, s * B), bx, gy, dirS < 0);
        ctx.save(); ctx.translate(bx, gy); ctx.scale(s * B * dirS, s * B);
        A.baseLive(ctx, P.a, col, P.hp / P.mhp, t + side, P.sl || 1);
        ctx.restore();
        let target = null, td = 1e9;
        for (const u of b.u) if (u[1] !== side) { const d = Math.abs(u[3] - S.BASE_FRONT[side]); if (d < td) { td = d; target = u; } }
        for (let k = 0; k < 4; k++) {
          const tt = P.tu[k];
          if (tt == null || tt < 0) continue;
          const tp = this.turretPos(side, k);
          const ts = S.turretStats(Math.floor(tt / 3), tt % 3);
          let aim = 0.12;
          if (target && td < ts.range + 80) aim = Math.atan2(-26 - (tp.y - 14), Math.max(10, Math.abs(target[3] - tp.x)));
          if (tt % 3 === 2) aim -= 0.45;
          aim = Math.max(-0.7, Math.min(1.1, aim));
          const kick = Math.max(0, 1 - (now - this.tKick[side][k]) / 150);
          const spr = A.turretSprites(tt, col, s * B);
          const X = this.wx(tp.x), Y = gy + tp.y * s;
          A.blit(ctx, spr.mount, X, Y, dirS < 0);
          ctx.save(); ctx.translate(X, Y - 12 * s * B); ctx.scale(dirS, 1); ctx.rotate(aim); ctx.translate(-kick * 4 * s * B, 0);
          ctx.drawImage(spr.gun.canvas, -spr.gun.ox, -spr.gun.oy);
          ctx.restore();
        }
      }

      // units (heavies first so infantry draws on top)
      const list = [];
      for (const u of b.u) { const pu = a._m.get(u[0]); list.push([u, pu ? pu[3] + (u[3] - pu[3]) * alpha : u[3]]); }
      list.sort((p, q) => (q[0][2] % 3 === 2) - (p[0][2] % 3 === 2));
      const alive = new Set();
      const us = s * U;
      for (const [u, x] of list) {
        const [id, side, type, , hp, state] = u;
        alive.add(id);
        const an = this.animOf(id);
        if (an.x !== null) an.ph += Math.abs(x - an.x) * 0.25;
        an.x = x;
        const X = this.wx(x);
        if (X < -90 * us || X > W + 90 * us) continue;
        const atkK = an.atk ? (now - an.atk) / 380 : 1;
        const af = atkK < 1 ? Math.min(5, Math.floor(atkK * 6)) : 0;
        const wf = state === 0 ? Math.floor(((an.ph % (Math.PI * 2)) / (Math.PI * 2)) * 8) % 8 : -1;
        A.blit(ctx, A.unitSprite(type, this.col(side), wf, af, us), X, gy, this.dir(side) < 0);
        if (hp < 100) {
          const bw = (type % 3 === 2 ? 44 : 28) * s, bh = Math.max(3, 4 * s);
          const bxx = X - bw / 2, by = gy - (HEIGHT[type] * U + 10) * s;
          ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(bxx - 1, by - 1, bw + 2, bh + 2);
          ctx.fillStyle = side === this.side ? '#5fe07a' : '#ff5a5a';
          ctx.fillRect(bxx, by, bw * hp / 100, bh);
        }
      }
      if (this.anim.size > alive.size + 50) for (const id of this.anim.keys()) if (!alive.has(id)) this.anim.delete(id);

      this.drawSpecials(b, rt, t);
      this.drawFx(now);
      if (this.hud) this.drawMinimap(b);
      if (this.hud && (this.hudDirty || now - (this._hudT || 0) > 250)) { this.updateHud(L); this.hudDirty = 0; this._hudT = now; }
    }

    drawMinimap(sn) {
      const ctx = this.ctx, m = this.minimapRect(), d = this.dpr;
      const k = (x) => m.x + ((this.fx_(x) - VIEW_L) / (VIEW_R - VIEW_L)) * m.w;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; A.rr(ctx, m.x - 3 * d, m.y - 3 * d, m.w + 6 * d, m.h + 6 * d, 5 * d); ctx.fill();
      for (let side = 0; side < 2; side++) { ctx.fillStyle = A.TEAM[this.col(side)]; ctx.fillRect(k(S.BASE_X[side]) - 3 * d, m.y, 6 * d, m.h); }
      for (const u of sn.u) { ctx.fillStyle = u[1] === this.side ? '#8cd0ff' : '#ff9a90'; ctx.fillRect(k(u[3]) - 1.5 * d, m.y + m.h * 0.3, 3 * d, m.h * 0.4); }
      const x0 = m.x + ((this.cam - VIEW_L) / (VIEW_R - VIEW_L)) * m.w, w = (this.viewW() / (VIEW_R - VIEW_L)) * m.w;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * d; ctx.strokeRect(Math.max(m.x, x0), m.y - 1 * d, Math.min(w, m.w), m.h + 2 * d);
    }

    drawSpecials(sn, rt, t) {
      const ctx = this.ctx, s = this.s, gy = this.gy;
      for (const im of sn.im) {
        const [side, age, x, at] = im;
        if (age === 4) continue;
        const ticksLeft = at - rt, fall = age === 3 ? 10 : 16;
        if (ticksLeft > fall || ticksLeft < 0) continue;
        const k = 1 - ticksLeft / fall, h = (1 - k) * 420;
        const dx = age === 0 ? (1 - k) * 170 * S.DIR[side] * -1 : age === 1 ? (1 - k) * 40 * S.DIR[side] * -1 : 0;
        ctx.save(); ctx.translate(this.wx(x + dx), gy - h * s - 6 * s); ctx.scale(s * 1.2 * (age === 0 ? -this.dir(side) : 1), s * 1.2);
        A.specialFaller(ctx, age, A.TEAM[this.col(side)]);
        ctx.restore();
      }
      for (const f of sn.fx) {
        const [side, age, start, dur, x0, x1] = f;
        const el = (rt - start) / S.TICK_RATE;
        if (el < 0 || el > dur) continue;
        if (age === 3) {
          const k = (el - 0.3) / 2.4, x = x0 - S.DIR[side] * 250 + (x1 - x0 + S.DIR[side] * 500) * k;
          ctx.save(); ctx.translate(this.wx(x), gy - 360 * s); ctx.scale(s * 1.4 * this.dir(side), s * 1.4); A.plane(ctx, A.TEAM[this.col(side)]); ctx.restore();
        } else if (age === 4) {
          const k = Math.max(0, Math.min(1, (el - 0.8) / 1.8)), X = this.wx(x0 + (x1 - x0) * k);
          const on = el > 0.6 && el < 2.7;
          ctx.save();
          ctx.globalAlpha = on ? 0.9 : Math.max(0, 0.4 - Math.abs(el - 0.6));
          const w = (on ? 16 : 5) * s * (1 + Math.sin(t * 40) * 0.15);
          const g = ctx.createLinearGradient(X - w, 0, X + w, 0);
          g.addColorStop(0, 'rgba(255,61,240,0)'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, 'rgba(255,61,240,0)');
          ctx.fillStyle = g; ctx.fillRect(X - w * 2, 0, w * 4, gy);
          ctx.globalAlpha = 1;
          if (on) A.circ(ctx, X, gy - 4 * s, 20 * s, 'rgba(255,180,250,0.6)');
          ctx.restore();
        }
      }
    }

    drawFx(now) {
      const ctx = this.ctx, s = this.s, gy = this.gy;
      const keep = [];
      for (const f of this.fx) {
        const k = (now - f.t0) / f.life;
        if (k < 0) { keep.push(f); continue; }
        if (k >= 1) { if (f.k === 'proj' && f.boom) keep.push({ k: 'boom', x: f.x1, y: f.y1, r: 16, t0: now, life: 360, age: f.age }); continue; }
        keep.push(f);
        if (f.k === 'proj') {
          const x = f.x0 + (f.x1 - f.x0) * k, y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * f.arc;
          const dy = (f.y1 - f.y0) - Math.cos(k * Math.PI) * Math.PI * f.arc;
          const ang = Math.atan2(dy * s, this.wx(f.x1) - this.wx(f.x0));
          ctx.save(); ctx.translate(this.wx(x), gy + y * s); ctx.rotate(ang); ctx.scale(s * 1.15, s * 1.15);
          A.PROJ[f.p](ctx, A.TEAM[this.col(f.side)]);
          ctx.restore();
        } else if (f.k === 'part') {
          const tt = (now - f.t0) / 1000, x = f.x + f.vx * tt, y = Math.min(0, f.y + f.vy * tt + 260 * tt * tt);
          ctx.globalAlpha = 1 - k; ctx.fillStyle = f.c; ctx.fillRect(this.wx(x) - 2 * s, gy + y * s - 2 * s, 4 * s, 4 * s); ctx.globalAlpha = 1;
        } else if (f.k === 'boom') A.explosion(ctx, this.wx(f.x), gy + f.y * s, f.r * s, k, f.age);
        else if (f.k === 'spark') {
          ctx.strokeStyle = `rgba(255,255,200,${1 - k})`; ctx.lineWidth = 2 * s;
          for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; ctx.beginPath(); ctx.moveTo(this.wx(f.x), gy + f.y * s); ctx.lineTo(this.wx(f.x) + Math.cos(a) * 9 * s * (0.5 + k), gy + f.y * s + Math.sin(a) * 9 * s * (0.5 + k)); ctx.stroke(); }
        } else if (f.k === 'flash') A.circ(ctx, this.wx(f.x), gy + f.y * s, 5 * s * (1 - k) + 1, 'rgba(255,230,120,0.9)');
        else if (f.k === 'ring') {
          ctx.strokeStyle = f.c; ctx.globalAlpha = 1 - k; ctx.lineWidth = 5 * s;
          ctx.beginPath(); ctx.arc(this.wx(f.x), gy + f.y * s, (40 + k * 160) * s, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        }
      }
      this.fx = keep.length > 400 ? keep.slice(-400) : keep;
      ctx.textAlign = 'center';
      ctx.font = `bold ${Math.round(15 * s)}px Trebuchet MS, sans-serif`;
      this.texts = this.texts.filter(tx => {
        const k = (now - tx.t0) / 900;
        if (k >= 1) return false;
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = '#000'; ctx.fillText(tx.txt, this.wx(tx.x) + 1.5, gy + (tx.y - k * 26) * s + 1.5);
        ctx.fillStyle = tx.c; ctx.fillText(tx.txt, this.wx(tx.x), gy + (tx.y - k * 26) * s);
        ctx.globalAlpha = 1;
        return true;
      });
    }

    // ---------- HUD ----------
    bindHud() {
      const send = (inp) => { AU.unlock(); this.onInput(inp); };
      this.send = send;
      const offs = [];
      const on = (el, ev, fn) => { el.addEventListener(ev, fn); offs.push(() => el.removeEventListener(ev, fn)); };
      document.querySelectorAll('#hudBottom .ubtn').forEach(btn => on(btn, 'click', () => this.trySpawn(+btn.dataset.k)));
      on($('btnEvolve'), 'click', () => this.tryEvolve());
      on($('btnSpecial'), 'click', () => this.trySpecial());
      document.querySelectorAll('#hudBottom .tslot').forEach(btn => on(btn, 'click', (ev) => { ev.stopPropagation(); this.openTurretMenu(+btn.dataset.slot, btn); }));
      on(document, 'click', (ev) => { if (!ev.target.closest('#turretMenu')) $('turretMenu').classList.add('hidden'); });
      on($('turretMenu'), 'click', (ev) => {
        const b = ev.target.closest('button'); if (!b || b.disabled) return;
        if (b.dataset.a === 'slot') send({ t: 'slot' });
        else send({ t: 'turret', slot: this.menuSlot, a: b.dataset.a, k: +b.dataset.k || 0 });
        $('turretMenu').classList.add('hidden');
      });
      this._unbind = () => offs.forEach(f => f());
      this._key = (ev) => {
        if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
        const k = ev.key.toLowerCase();
        if (k === 'arrowleft' || k === 'arrowright' || k === 'a' || k === 'd') { this.keys.add(k); return; }
        if (k === '1' || k === '2' || k === '3') this.trySpawn(+k - 1);
        else if (k === 'q') this.trySpecial();
        else if (k === 'e') this.tryEvolve();
        else if (k === 'home') { this.cam = VIEW_L; this.clampCam(); }
        else if (k.length === 1 && 'zxcv'.includes(k)) {
          const slot = 'zxcv'.indexOf(k);
          const btn = document.querySelector(`#hudBottom .tslot[data-slot="${slot}"]`);
          if (btn) this.openTurretMenu(slot, btn);
        }
      };
      this._keyup = (ev) => this.keys.delete(ev.key.toLowerCase());
      this._blur = () => this.keys.clear();
      window.addEventListener('keydown', this._key);
      window.addEventListener('keyup', this._keyup);
      window.addEventListener('blur', this._blur);
    }
    myP() { return this.latest ? this.latest.p[this.side] : null; }
    trySpawn(k) {
      const P = this.myP(); if (!P) return;
      const st = S.unitStats(P.a, k);
      if (P.g < st.cost || P.q.length >= S.QUEUE_MAX) { AU.sfx.deny(); return; }
      AU.sfx.click(); this.send({ t: 'spawn', k });
    }
    tryEvolve() { const P = this.myP(); if (!P) return; const c = S.evolveCost(P.a); if (c === null || P.xp < c) { AU.sfx.deny(); return; } this.send({ t: 'evolve' }); }
    trySpecial() { const P = this.myP(); if (!P) return; if (P.sc > 0) { AU.sfx.deny(); return; } this.send({ t: 'special' }); }

    openTurretMenu(slot, btn) {
      const P = this.myP(); if (!P) return;
      this.menuSlot = slot;
      const m = $('turretMenu');
      const items = [];
      const sl = P.sl || 1, tt = P.tu[slot];
      if (slot >= sl) {
        if (slot === sl) items.push({ a: 'slot', label: 'Unlock turret spot ' + (slot + 1), sub: S.slotCost(slot) + ' gold', ok: P.g >= S.slotCost(slot) });
        else items.push({ a: 'none', label: 'Unlock spot ' + (sl + 1) + ' first', sub: '', ok: false });
      } else if (tt < 0) {
        for (let k = 0; k < 3; k++) {
          const ts = S.turretStats(P.a, k);
          items.push({ a: 'buy', k, icon: A.turretIcon(ts.type, this.col(this.side), 34), label: ts.name, sub: `${ts.cost} gold`, desc: ['Fast, cheap', 'Long range', 'Heavy splash'][k] + ` · dmg ${ts.dmg} · range ${ts.range}`, ok: P.g >= ts.cost });
        }
      } else {
        const ts = S.turretStats(Math.floor(tt / 3), tt % 3);
        items.push({ a: 'sell', label: `Sell ${ts.name}`, sub: `+${Math.floor(P.tp[slot] * 0.5)} gold`, ok: true });
      }
      m.innerHTML = '';
      for (const it of items) {
        const b = document.createElement('button');
        b.dataset.a = it.a; if (it.k != null) b.dataset.k = it.k; b.disabled = !it.ok;
        if (it.icon) { const ic = document.createElement('span'); ic.className = 'mic'; ic.appendChild(it.icon); b.appendChild(ic); }
        const txt = document.createElement('span'); txt.className = 'mtx';
        const l = document.createElement('b'); l.textContent = it.label; txt.appendChild(l);
        if (it.desc) { const d = document.createElement('i'); d.textContent = it.desc; txt.appendChild(d); }
        b.appendChild(txt);
        const sub = document.createElement('small'); sub.textContent = it.sub; b.appendChild(sub);
        m.append(b);
      }
      const r = btn.getBoundingClientRect();
      m.classList.remove('hidden');
      m.style.left = Math.min(window.innerWidth - m.offsetWidth - 6, Math.max(6, r.left + r.width / 2 - m.offsetWidth / 2)) + 'px';
      m.style.top = Math.max(6, r.top - m.offsetHeight - 8) + 'px';
    }

    buildUnitButtons(age) {
      document.querySelectorAll('#hudBottom .ubtn').forEach(btn => {
        const k = +btn.dataset.k, st = S.unitStats(age, k);
        const icon = btn.querySelector('.uicon');
        icon.innerHTML = ''; icon.appendChild(A.unitIcon(st.type, this.col(this.side), 46));
        btn.querySelector('.uname').textContent = st.name;
        btn.querySelector('.cost').textContent = st.cost;
        btn.querySelector('.utime').textContent = st.spawn + 's';
        btn.title = `${st.name} [${k + 1}] — HP ${st.hp}, damage ${st.dmg}, range ${st.range}, speed ${st.speed}, train ${st.spawn}s`;
      });
      const sp = $('btnSpecial');
      sp.querySelector('.sname').textContent = S.SPECIAL_NAMES[age];
      sp.title = S.SPECIAL_NAMES[age] + ' [Q] — ' + S.SPECIAL_CD + 's cooldown';
      document.querySelectorAll('#hudBottom .tslot').forEach(b => { b.dataset.key = ''; });
    }

    updateHud(L) {
      const me = this.side, P = L.p[me], E = L.p[1 - me];
      $('gold').textContent = fmtNum(P.g);
      const ec = S.evolveCost(P.a);
      $('xpFill').style.width = (ec ? Math.min(100, P.xp / ec * 100) : 100) + '%';
      $('xpText').textContent = ec ? `${fmtNum(P.xp)} / ${fmtNum(ec)} XP` : `${fmtNum(P.xp)} XP · max age`;
      const ev = $('btnEvolve');
      ev.disabled = !(ec && P.xp >= ec);
      ev.classList.toggle('ready', !ev.disabled);
      ev.querySelector('.evname').textContent = ec ? 'Evolve → ' + S.AGES[P.a + 1] : S.AGES[4];
      $('myAge').textContent = S.AGES[P.a]; $('foeAge').textContent = S.AGES[E.a];
      $('myName').textContent = this.names[me]; $('foeName').textContent = this.names[1 - me];
      const setBar = (id, p) => { const el = $(id); el.querySelector('.fill').style.width = Math.max(0, p.hp / p.mhp * 100) + '%'; el.querySelector('span').textContent = fmtNum(p.hp) + ' / ' + fmtNum(p.mhp); };
      setBar('myHp', P); setBar('foeHp', E);
      const clock = $('clock');
      clock.textContent = fmtTime(L.t / S.TICK_RATE);
      clock.classList.toggle('storm', !!L.ot);
      document.querySelectorAll('#hudBottom .ubtn').forEach(btn => {
        const st = S.unitStats(P.a, +btn.dataset.k);
        btn.classList.toggle('poor', P.g < st.cost || P.q.length >= S.QUEUE_MAX);
      });
      document.querySelectorAll('#queue .qs').forEach((el, i) => {
        const type = P.q[i], key = type == null ? '' : String(type);
        if (el.dataset.key !== key) { el.dataset.key = key; el.innerHTML = ''; if (type != null) el.appendChild(A.unitIcon(type, this.col(me), 26)); }
      });
      const head = P.q.length ? S.UNIT_STATS[P.q[0]] : null;
      $('qFill').style.width = head ? Math.min(100, P.qp / head.spawn * 100) + '%' : '0%';
      const sl = P.sl || 1;
      document.querySelectorAll('#hudBottom .tslot').forEach(btn => {
        const k = +btn.dataset.slot, tt = P.tu[k];
        const state = k >= sl ? (k === sl ? 'next' : 'locked') : tt < 0 ? 'empty' : 'own';
        const key = state + ':' + tt;
        if (btn.dataset.key !== key) {
          btn.dataset.key = key;
          const ic = btn.querySelector('.ticon'); ic.innerHTML = '';
          const lab = btn.querySelector('.tlabel');
          if (state === 'own') { const ts = S.turretStats(Math.floor(tt / 3), tt % 3); ic.appendChild(A.turretIcon(tt, this.col(me), 32)); lab.textContent = ts.name; }
          else if (state === 'empty') { ic.textContent = '+'; lab.textContent = 'Build'; }
          else { ic.textContent = '🔒'; lab.textContent = state === 'next' ? 'Unlock' : 'Locked'; }
          btn.classList.toggle('locked', state === 'locked' || state === 'next');
          btn.title = `Turret spot ${k + 1} [${'ZXCV'[k]}]`;
        }
        btn.querySelector('.tcost').textContent = state === 'next' ? S.slotCost(k) + 'g' : state === 'empty' ? 'from ' + S.turretStats(P.a, 0).cost + 'g' : '';
        btn.classList.toggle('old', state === 'own' && Math.floor(tt / 3) < P.a);
      });
      const sp = $('btnSpecial');
      sp.style.setProperty('--cd', ((P.sc > 0 ? P.sc / S.SPECIAL_CD : 0) * 360) + 'deg');
      sp.classList.toggle('ready', P.sc <= 0);
      sp.querySelector('.scd').textContent = P.sc > 0 ? Math.ceil(P.sc) + 's' : 'READY';
    }

    // ---------- chat ----------
    addChat(m) {
      if (!this.hud) return;
      const log = $('chatLog');
      const row = document.createElement('div');
      row.className = 'cm' + (m.system ? ' sys' : '');
      if (!m.system) {
        const n = document.createElement('b');
        n.textContent = m.name + ': ';
        n.style.color = A.TEAM_LIGHT[this.col(m.side)] || '#fff';
        row.appendChild(n);
      }
      const tx = document.createElement('span');
      tx.textContent = m.emote ? (EMOTES[m.emote] || m.emote) : m.text;
      if (m.emote) tx.className = 'emo';
      row.appendChild(tx);
      log.appendChild(row);
      while (log.children.length > 7) log.removeChild(log.firstChild);
      setTimeout(() => row.classList.add('old'), 9000);
      if (!m.system && m.side !== this.side) AU.sfx.chat();
    }
  }

  window.EraGame = { GameView, EMOTES, fmtTime };
})();
