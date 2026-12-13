/* Era Siege — game view: snapshot interpolation, rendering, effects, HUD, input.
 * Works the same for online matches (snapshots from the server) and vs AI
 * (snapshots from a local simulation). */
(function () {
  'use strict';
  const S = window.EraSim, A = window.EraArt, AU = window.EraAudio;
  const TICK_MS = 1000 / S.TICK_RATE;
  const INTERP_MS = 110;
  const U = 1.35;   // unit sprite scale vs world scale
  const B = 1.15;   // base sprite scale
  const HEIGHT = [46, 44, 52, 46, 44, 60, 46, 46, 34, 46, 44, 36, 46, 44, 64];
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
      this.onChat = opts.onChat || (() => {});
      this.hud = this.mode !== 'demo';
      this.flip = this.side === 1 && this.mode !== 'demo';
      this.snaps = [];
      this.latest = null;
      this.offset = null;
      this.processed = -1;
      this.fx = [];
      this.texts = [];
      this.anim = new Map();
      this.tKick = [[0, 0, 0], [0, 0, 0]];
      this.shake = [0, 0];
      this.lastAge = -1;
      this.running = true;
      this.frozen = false;
      this.hudDirty = 0;
      this.layout();
      this._resize = () => this.layout();
      window.addEventListener('resize', this._resize);
      if (this.hud) this.bindHud();
      this._raf = requestAnimationFrame(t => this.frame(t));
    }

    destroy() {
      this.running = false;
      cancelAnimationFrame(this._raf);
      window.removeEventListener('resize', this._resize);
      if (this._key) window.removeEventListener('keydown', this._key);
      if (this._unbind) this._unbind();
    }

    layout() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = this.canvas.getBoundingClientRect();
      const w = Math.max(320, r.width || window.innerWidth), h = Math.max(200, r.height || window.innerHeight);
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      this.dpr = dpr;
      const W = this.canvas.width, H = this.canvas.height;
      const bottom = this.hud ? (($('hudBottom') && $('hudBottom').offsetHeight) || 110) : 0;
      const top = this.hud ? (($('hudTop') && $('hudTop').offsetHeight) || 56) : 0;
      this.gy = H - (bottom + (this.hud ? 26 : 70)) * dpr;
      this.s = Math.min(W / 1660, (this.gy - top * dpr) / 310);
      this.ox = (W - S.WORLD_W * this.s) / 2;
    }
    // Player 2 sees a mirrored lane so everyone plays from the left in blue.
    wx(x) { return this.ox + (this.flip ? S.WORLD_W - x : x) * this.s; }
    dir(side) { return S.DIR[side] * (this.flip ? -1 : 1); }
    col(side) { return this.flip ? 1 - side : side; }

    // ---------- snapshots ----------
    push(snap) {
      const now = performance.now();
      const sample = snap.t * TICK_MS - now;
      if (this.offset === null || sample < this.offset - 400) this.offset = sample;
      else this.offset += (sample - this.offset) * (sample > this.offset ? 0.5 : 0.05);
      this.snaps.push(snap);
      if (this.snaps.length > 40) this.snaps.splice(0, this.snaps.length - 40);
      this.latest = snap;
      if (this.processed < 0) this.processed = snap.t - 1;
      this.hudDirty = 1;
      if (snap.o) this.flushEvents(snap.t);   // make sure final events play
    }
    reset(snap) { this.snaps = []; this.offset = null; this.processed = -1; this.anim.clear(); this.fx = []; if (snap) this.push(snap); }

    renderTick(now) {
      if (!this.latest) return 0;
      let rt = (now + this.offset - INTERP_MS) / TICK_MS;
      if (rt > this.latest.t) rt = this.latest.t;
      const first = this.snaps[0];
      if (rt < first.t) rt = first.t;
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
          for (let i = 0; i < 8; i++) this.fx.push({ k: 'part', x, y: -20, vx: (Math.random() - 0.5) * 90, vy: -60 - Math.random() * 80, t0: now, life: 600, c: this.col(side) === 0 ? '#7ab8ff' : '#ff8a8a' });
          if (side !== me && this.mode !== 'demo') {
            const g = Math.round(S.killGold(S.UNIT_STATS[type]));
            this.texts.push({ x, y: -HEIGHT[type] * U - 14, txt: '+' + g, t0: now, c: '#ffd84a' });
            if (sfx) sfx.coin();
          } else if (sfx) sfx.die();
          break;
        }
        case 'shot': {
          const [, side, type, ux, tx] = e;
          // find the shooter for its attack animation
          let best = null, bd = 30;
          for (const u of sn.u) if (u[1] === side && u[2] === type) { const d = Math.abs(u[3] - ux); if (d < bd) { bd = d; best = u; } }
          if (best) { const a = this.animOf(best[0]); a.atk = now; }
          const st = A.shotStyle(type);
          const age = Math.floor(type / 3);
          if (st) {
            this.fx.push({ k: 'proj', p: st.p, x0: ux + S.DIR[side] * 16, y0: (type % 3 === 2 ? -24 : -30) * U, x1: tx, y1: -26, t0: now, life: st.t * 1000, arc: st.arc, side, boom: st.boom, age });
            if (st.flash) this.fx.push({ k: 'flash', x: ux + S.DIR[side] * 28, y: (type % 3 === 2 ? -26 : -29) * U, t0: now, life: 80 });
            if (sfx) sfx.shoot(age);
          } else {
            this.fx.push({ k: 'spark', x: tx - S.DIR[side] * 10, y: -30, t0: now + 80, life: 160 });
            if (sfx && Math.random() < 0.5) sfx.hit(type % 3 === 2);
          }
          break;
        }
        case 'tshot': {
          const [, side, slot, age, tx] = e;
          this.tKick[side][slot] = now;
          const st = A.shotStyle(100 + age);
          const p = this.turretPos(side, slot);
          this.fx.push({ k: 'proj', p: st.p, x0: p.x + S.DIR[side] * 16, y0: p.y - 8, x1: tx, y1: -22, t0: now, life: st.t * 1000 + Math.abs(tx - p.x) * 0.4, arc: st.arc, side, age });
          if (sfx) sfx.shoot(age);
          break;
        }
        case 'boom': {
          const [, , age, x] = e;
          this.fx.push({ k: 'boom', x, y: -6, r: 26, t0: now, life: 500, age });
          for (let i = 0; i < 6; i++) this.fx.push({ k: 'part', x, y: -4, vx: (Math.random() - 0.5) * 160, vy: -90 - Math.random() * 120, t0: now, life: 700, c: '#5a4a3a' });
          if (sfx && Math.random() < 0.6) sfx.boom(age >= 2);
          break;
        }
        case 'bhit': this.shake[e[1]] = now; if (sfx && Math.random() < 0.15) sfx.baseHit(); break;
        case 'evolve': {
          const [, side, age] = e;
          if (this.mode === 'demo') break;
          if (side === me) { if (sfx) sfx.evolve(); this.banner(S.AGES[age] + '!', 'You evolved — new units, turrets and a stronger base.'); }
          else this.banner('Enemy evolved', 'They reached the ' + S.AGES[age] + '.', true);
          this.fx.push({ k: 'ring', x: S.BASE_X[side], y: -100, t0: now, life: 900, c: A.TEAM[this.col(side)] });
          break;
        }
        case 'special': {
          const [, side, age] = e;
          if (this.mode === 'demo') break;
          if (sfx) sfx.special(age);
          this.banner(S.SPECIAL_NAMES[age], side === me ? 'Incoming on the enemy!' : 'Enemy special — brace!', side !== me);
          break;
        }
        case 'tbuy': case 'tsell': if (sfx && e[1] === me) sfx.click(); break;
        case 'overtime': if (this.mode !== 'demo') this.banner('Siege Storm', 'Both bases are crumbling. Push into their half!', true); break;
      }
    }
    animOf(id) { let a = this.anim.get(id); if (!a) { a = { ph: Math.random() * 6, atk: 0, x: null }; this.anim.set(id, a); } return a; }
    turretPos(side, slot) { return { x: S.BASE_X[side] + S.DIR[side] * 42 * B, y: -A.SLOT_Y[slot] * B }; }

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
    frame(tms) {
      if (!this.running) return;
      this._raf = requestAnimationFrame(t => this.frame(t));
      const now = performance.now();
      const dt = Math.min(0.05, (now - (this._last || now)) / 1000);
      this._last = now;
      const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height, s = this.s, gy = this.gy;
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
      A.background(ctx, myAge, W, H, gy, s, t);
      if (!L) return;

      // interpolation pair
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
        const P = b.p[side];
        const sh = now - this.shake[side] < 120 ? (Math.random() - 0.5) * 3 : 0;
        ctx.save();
        ctx.translate(this.wx(S.BASE_X[side]) + sh * s, gy);
        ctx.scale(s * B * this.dir(side), s * B);
        A.drawBase(ctx, this.col(side), P.a, P.hp / P.mhp, t + side);
        ctx.restore();
        // turrets aim at the nearest enemy
        let target = null, td = 1e9;
        for (const u of b.u) if (u[1] !== side) { const d = Math.abs(u[3] - S.BASE_FRONT[side]); if (d < td) { td = d; target = u; } }
        for (let k = 0; k < 3; k++) {
          const ta = P.tu[k];
          if (ta < 0) continue;
          const tp = this.turretPos(side, k);
          let aim = 0.15;
          if (target && td < S.turretStats(ta).range + 80) aim = Math.atan2(-22 - (tp.y - 8), Math.max(10, Math.abs(target[3] - tp.x)));
          aim = Math.max(-0.3, Math.min(1.2, aim));
          const kick = Math.max(0, 1 - (now - this.tKick[side][k]) / 150);
          ctx.save();
          ctx.translate(this.wx(tp.x), gy + tp.y * s);
          ctx.scale(s * B * this.dir(side), s * B);
          A.drawTurret(ctx, this.col(side), ta, aim, kick);
          ctx.restore();
        }
      }

      // units (heavies first so infantry draws on top)
      const list = [];
      for (const u of b.u) {
        const pu = a._m.get(u[0]);
        const x = pu ? pu[3] + (u[3] - pu[3]) * alpha : u[3];
        list.push([u, x]);
      }
      list.sort((p, q) => (q[0][2] % 3 === 2) - (p[0][2] % 3 === 2));
      const alive = new Set();
      for (const [u, x] of list) {
        const [id, side, type, , hp, state] = u;
        alive.add(id);
        const an = this.animOf(id);
        if (an.x !== null) an.ph += Math.abs(x - an.x) * 0.28;
        an.x = x;
        const atkK = an.atk ? (now - an.atk) / 380 : 1;
        const atk = atkK < 1 ? atkK : 0;
        ctx.save();
        ctx.translate(this.wx(x), gy);
        ctx.scale(s * U * this.dir(side), s * U);
        A.drawUnit(ctx, type, this.col(side), an.ph, atk, state === 0);
        ctx.restore();
        if (hp < 100) {
          const bw = (type % 3 === 2 ? 40 : 24) * s, bh = Math.max(2, 3.6 * s);
          const bx = this.wx(x) - bw / 2, by = gy - (HEIGHT[type] * U + 8) * s;
          ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
          ctx.fillStyle = side === this.side ? '#5fe07a' : '#ff5a5a';
          ctx.fillRect(bx, by, bw * hp / 100, bh);
        }
      }
      if (this.anim.size > alive.size + 50) for (const id of this.anim.keys()) if (!alive.has(id)) this.anim.delete(id);

      this.drawSpecials(b, rt, now, t);
      this.drawFx(now, dt);
      if (this.hud && (this.hudDirty || now - (this._hudT || 0) > 250)) { this.updateHud(L, now); this.hudDirty = 0; this._hudT = now; }
    }

    drawSpecials(sn, rt, now, t) {
      const ctx = this.ctx, s = this.s, gy = this.gy;
      // pending impacts fall from the sky
      for (const im of sn.im) {
        const [side, age, x, at] = im;
        if (age === 4) continue;   // the orbital laser is drawn as a beam
        const ticksLeft = at - rt;
        const fall = age === 3 ? 10 : 16;
        if (ticksLeft > fall || ticksLeft < 0) continue;
        const k = 1 - ticksLeft / fall;
        const h = (1 - k) * 380;
        const dx = age === 0 ? (1 - k) * 160 * S.DIR[side] * -1 : age === 1 ? (1 - k) * 40 * S.DIR[side] * -1 : 0;
        ctx.save();
        ctx.translate(this.wx(x + dx), gy - h * s - 6 * s);
        ctx.scale(s * (age === 0 ? -this.dir(side) : 1), s);
        A.specialFaller(ctx, age, A.TEAM[this.col(side)]);
        ctx.restore();
      }
      for (const f of sn.fx) {
        const [side, age, start, dur, x0, x1] = f;
        const el = (rt - start) / S.TICK_RATE;
        if (el < 0 || el > dur) continue;
        if (age === 3) { // plane flies across
          const k = (el - 0.3) / 2.4;
          const x = x0 - S.DIR[side] * 250 + (x1 - x0 + S.DIR[side] * 500) * k;
          ctx.save(); ctx.translate(this.wx(x), gy - 330 * s); ctx.scale(s * 1.2 * this.dir(side), s * 1.2); A.plane(ctx, A.TEAM[this.col(side)]); ctx.restore();
        } else if (age === 4) { // orbital beam
          const k = Math.max(0, Math.min(1, (el - 0.8) / 1.8));
          const x = x0 + (x1 - x0) * k;
          const on = el > 0.6 && el < 2.7;
          const X = this.wx(x);
          ctx.save();
          ctx.globalAlpha = on ? 0.9 : Math.max(0, 0.4 - Math.abs(el - 0.6));
          const w = (on ? 14 : 4) * s * (1 + Math.sin(t * 40) * 0.15);
          const g = ctx.createLinearGradient(X - w, 0, X + w, 0);
          g.addColorStop(0, 'rgba(255,61,240,0)'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, 'rgba(255,61,240,0)');
          ctx.fillStyle = g; ctx.fillRect(X - w * 2, 0, w * 4, gy);
          ctx.globalAlpha = 1;
          if (on) A.circ(ctx, X, gy - 4 * s, 18 * s, 'rgba(255,180,250,0.6)');
          ctx.restore();
        }
      }
    }

    drawFx(now, dt) {
      const ctx = this.ctx, s = this.s, gy = this.gy;
      const keep = [];
      for (const f of this.fx) {
        const k = (now - f.t0) / f.life;
        if (k < 0) { keep.push(f); continue; }
        if (k >= 1) {
          if (f.k === 'proj' && f.boom) keep.push({ k: 'boom', x: f.x1, y: f.y1, r: 14, t0: now, life: 350, age: f.age });
          continue;
        }
        keep.push(f);
        if (f.k === 'proj') {
          const x = f.x0 + (f.x1 - f.x0) * k, y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * f.arc;
          const dy = (f.y1 - f.y0) - Math.cos(k * Math.PI) * Math.PI * f.arc;
          const ang = Math.atan2(dy * s, this.wx(f.x1) - this.wx(f.x0));
          ctx.save(); ctx.translate(this.wx(x), gy + y * s); ctx.rotate(ang); ctx.scale(s, s);
          A.PROJ[f.p](ctx, A.TEAM[this.col(f.side)]);
          ctx.restore();
        } else if (f.k === 'part') {
          const tt = (now - f.t0) / 1000;
          const x = f.x + f.vx * tt, y = Math.min(0, f.y + f.vy * tt + 260 * tt * tt);
          ctx.globalAlpha = 1 - k; ctx.fillStyle = f.c; ctx.fillRect(this.wx(x) - 1.5 * s, gy + y * s - 1.5 * s, 3 * s, 3 * s); ctx.globalAlpha = 1;
        } else if (f.k === 'boom') {
          A.explosion(ctx, this.wx(f.x), gy + f.y * s, f.r * s, k, f.age);
        } else if (f.k === 'spark') {
          ctx.strokeStyle = `rgba(255,255,200,${1 - k})`; ctx.lineWidth = 1.5 * s;
          for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.4; ctx.beginPath(); ctx.moveTo(this.wx(f.x), gy + f.y * s); ctx.lineTo(this.wx(f.x) + Math.cos(a) * 7 * s * (0.5 + k), gy + f.y * s + Math.sin(a) * 7 * s * (0.5 + k)); ctx.stroke(); }
        } else if (f.k === 'flash') {
          A.circ(ctx, this.wx(f.x), gy + f.y * s, 4 * s * (1 - k) + 1, 'rgba(255,230,120,0.9)');
        } else if (f.k === 'ring') {
          ctx.strokeStyle = f.c; ctx.globalAlpha = 1 - k; ctx.lineWidth = 4 * s;
          ctx.beginPath(); ctx.arc(this.wx(f.x), gy + f.y * s, (30 + k * 140) * s, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        }
      }
      this.fx = keep.length > 400 ? keep.slice(-400) : keep;
      // floating texts
      ctx.textAlign = 'center';
      ctx.font = `bold ${Math.round(13 * s)}px Trebuchet MS, sans-serif`;
      this.texts = this.texts.filter(tx => {
        const k = (now - tx.t0) / 900;
        if (k >= 1) return false;
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = '#000'; ctx.fillText(tx.txt, this.wx(tx.x) + 1, gy + (tx.y - k * 24) * s + 1);
        ctx.fillStyle = tx.c; ctx.fillText(tx.txt, this.wx(tx.x), gy + (tx.y - k * 24) * s);
        ctx.globalAlpha = 1;
        return true;
      });
    }

    // ---------- HUD ----------
    bindHud() {
      const send = (inp) => { AU.unlock(); this.onInput(inp); };
      this.send = send;
      const on = (el, ev, fn) => { el.addEventListener(ev, fn); (this._offs = this._offs || []).push(() => el.removeEventListener(ev, fn)); };
      document.querySelectorAll('#hudBottom .ubtn').forEach(btn => on(btn, 'click', () => this.trySpawn(+btn.dataset.k)));
      on($('btnEvolve'), 'click', () => this.tryEvolve());
      on($('btnSpecial'), 'click', () => this.trySpecial());
      document.querySelectorAll('#hudBottom .tslot').forEach(btn => on(btn, 'click', (ev) => { ev.stopPropagation(); this.openTurretMenu(+btn.dataset.slot, btn); }));
      on(document, 'click', (ev) => { if (!ev.target.closest('#turretMenu')) $('turretMenu').classList.add('hidden'); });
      on($('turretMenu'), 'click', (ev) => {
        const b = ev.target.closest('button'); if (!b || b.disabled) return;
        send({ t: 'turret', slot: this.menuSlot, a: b.dataset.a });
        $('turretMenu').classList.add('hidden');
      });
      this._unbind = () => (this._offs || []).forEach(f => f());
      this._key = (ev) => {
        if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
        const k = ev.key.toLowerCase();
        if (k === '1' || k === '2' || k === '3') this.trySpawn(+k - 1);
        else if (k === 'q') this.trySpecial();
        else if (k === 'e') this.tryEvolve();
        else if (k === 'z' || k === 'x' || k === 'c') {
          const slot = 'zxc'.indexOf(k), P = this.latest && this.latest.p[this.side];
          if (!P) return;
          if (ev.shiftKey) { if (P.tu[slot] >= 0) send({ t: 'turret', slot, a: 'sell' }); }
          else if (P.tu[slot] < 0) send({ t: 'turret', slot, a: 'buy' });
          else if (P.tu[slot] < P.a) send({ t: 'turret', slot, a: 'upgrade' });
        }
      };
      window.addEventListener('keydown', this._key);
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
      const ta = P.tu[slot];
      const items = [];
      if (ta < 0) {
        const ts = S.turretStats(P.a);
        items.push({ a: 'buy', label: `Buy ${ts.name}`, sub: `${ts.cost} gold`, ok: P.g >= ts.cost });
      } else {
        if (ta < P.a) { const c = S.turretUpgradeCost({ paid: P.tp[slot] }, P.a); items.push({ a: 'upgrade', label: `Upgrade to ${S.TURRET_NAMES[P.a]}`, sub: `${c} gold`, ok: P.g >= c }); }
        items.push({ a: 'sell', label: `Sell ${S.TURRET_NAMES[ta]}`, sub: `+${Math.floor(P.tp[slot] * 0.5)} gold`, ok: true });
      }
      m.innerHTML = '';
      for (const it of items) {
        const b = document.createElement('button');
        b.dataset.a = it.a; b.disabled = !it.ok;
        const l = document.createElement('span'); l.textContent = it.label;
        const sub = document.createElement('small'); sub.textContent = it.sub;
        b.append(l, sub); m.append(b);
      }
      const r = btn.getBoundingClientRect();
      m.classList.remove('hidden');
      m.style.left = Math.min(window.innerWidth - m.offsetWidth - 6, Math.max(6, r.left + r.width / 2 - m.offsetWidth / 2)) + 'px';
      m.style.top = (r.top - m.offsetHeight - 8) + 'px';
    }

    buildUnitButtons(age) {
      document.querySelectorAll('#hudBottom .ubtn').forEach(btn => {
        const k = +btn.dataset.k, st = S.unitStats(age, k);
        const icon = btn.querySelector('.uicon');
        icon.innerHTML = ''; icon.appendChild(A.unitIcon(st.type, this.col(this.side), 44));
        btn.querySelector('.uname').textContent = st.name;
        btn.querySelector('.cost').textContent = st.cost;
        btn.querySelector('.utime').textContent = st.spawn + 's';
        btn.title = `${st.name} [${k + 1}] — HP ${st.hp}, damage ${st.dmg}, range ${st.range}, speed ${st.speed}, train ${st.spawn}s`;
      });
      const sp = $('btnSpecial');
      sp.querySelector('.sname').textContent = S.SPECIAL_NAMES[age];
      sp.title = S.SPECIAL_NAMES[age] + ' [Q] — ' + S.SPECIAL_CD + 's cooldown';
    }

    updateHud(L, now) {
      const me = this.side, P = L.p[me], E = L.p[1 - me];
      $('gold').textContent = fmtNum(P.g);
      const ec = S.evolveCost(P.a);
      const xpPct = ec ? Math.min(100, P.xp / ec * 100) : 100;
      $('xpFill').style.width = xpPct + '%';
      $('xpText').textContent = ec ? `${fmtNum(P.xp)} / ${fmtNum(ec)} XP` : `${fmtNum(P.xp)} XP · max age`;
      const ev = $('btnEvolve');
      ev.disabled = !(ec && P.xp >= ec);
      ev.classList.toggle('ready', !ev.disabled);
      ev.querySelector('.evname').textContent = ec ? 'Evolve → ' + S.AGES[P.a + 1] : S.AGES[4];
      $('myAge').textContent = S.AGES[P.a];
      $('foeAge').textContent = S.AGES[E.a];
      $('myName').textContent = this.names[me];
      $('foeName').textContent = this.names[1 - me];
      const setBar = (id, p) => { const el = $(id); el.querySelector('.fill').style.width = Math.max(0, p.hp / p.mhp * 100) + '%'; el.querySelector('span').textContent = fmtNum(p.hp) + ' / ' + fmtNum(p.mhp); };
      setBar('myHp', P); setBar('foeHp', E);
      const clock = $('clock');
      clock.textContent = fmtTime(L.t / S.TICK_RATE);
      clock.classList.toggle('storm', !!L.ot);
      // unit buttons
      document.querySelectorAll('#hudBottom .ubtn').forEach(btn => {
        const st = S.unitStats(P.a, +btn.dataset.k);
        btn.classList.toggle('poor', P.g < st.cost || P.q.length >= S.QUEUE_MAX);
      });
      // queue
      const slots = document.querySelectorAll('#queue .qs');
      slots.forEach((el, i) => {
        const type = P.q[i];
        const key = type == null ? '' : type + ':' + this.side;
        if (el.dataset.key !== key) {
          el.dataset.key = key; el.innerHTML = '';
          if (type != null) el.appendChild(A.unitIcon(type, this.col(this.side), 26));
        }
      });
      const head = P.q.length ? S.UNIT_STATS[P.q[0]] : null;
      $('qFill').style.width = head ? Math.min(100, P.qp / head.spawn * 100) + '%' : '0%';
      // turrets
      document.querySelectorAll('#hudBottom .tslot').forEach(btn => {
        const k = +btn.dataset.slot, ta = P.tu[k];
        const key = ta + ':' + P.a;
        if (btn.dataset.key !== key) {
          btn.dataset.key = key;
          const ic = btn.querySelector('.ticon'); ic.innerHTML = '';
          if (ta >= 0) ic.appendChild(A.turretIcon(ta, this.col(this.side), 30)); else ic.textContent = '+';
          btn.querySelector('.tlabel').textContent = ta >= 0 ? S.TURRET_NAMES[ta] : 'Empty';
          btn.title = (ta >= 0 ? S.TURRET_NAMES[ta] + (ta < P.a ? ' (can upgrade)' : '') : 'Empty turret slot') + ` [${'ZXC'[k]}] · Shift+${'ZXC'[k]} sells`;
        }
        btn.classList.toggle('upg', ta >= 0 && ta < P.a);
        btn.querySelector('.tcost').textContent = ta < 0 ? S.turretStats(P.a).cost + 'g' : ta < P.a ? '↑' + S.turretUpgradeCost({ paid: P.tp[k] }, P.a) : '';
      });
      // special
      const sp = $('btnSpecial');
      const pct = P.sc > 0 ? P.sc / S.SPECIAL_CD : 0;
      sp.style.setProperty('--cd', (pct * 360) + 'deg');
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
        n.style.color = A.TEAM[this.col(m.side)] || '#fff';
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
