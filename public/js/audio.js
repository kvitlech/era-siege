/* Era Siege — audio. Original procedural music (one looping theme per age) and
 * synthesized sound effects, all built with the Web Audio API.
 * If /audio/age1.mp3 … age5.mp3 exist they replace the generated themes. */
(function () {
  'use strict';
  const STORE = 'eraSiege.audio';
  const settings = Object.assign({ music: 0.55, sfx: 0.8, muted: false }, (() => {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
  })());
  function save() { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch (e) { /* storage blocked */ } }

  let ac = null, master, musicBus, sfxBus, noiseBuf, comp;
  const fileTracks = [null, null, null, null, null];   // HTMLAudioElement per age if provided
  let filesChecked = false;

  // ---------- player's own music file (stays in this browser, IndexedDB) ----------
  let userEl = null, userName = '';
  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('no indexedDB'));
      const req = indexedDB.open('eraSiege', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('music');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction('music', mode), st = tx.objectStore('music');
        const r = fn(st);
        tx.oncomplete = () => resolve(r && r.result);
        tx.onerror = () => reject(tx.error);
      };
    });
  }
  function useUserBlob(blob, name) {
    if (userEl) { userEl.pause(); URL.revokeObjectURL(userEl.src); }
    userEl = new Audio(URL.createObjectURL(blob));
    userEl.loop = true; userEl.volume = settings.muted ? 0 : settings.music;
    userName = name || 'your file';
  }
  function loadUserTrack() {
    return idb('readonly', st => st.get('track')).then(rec => { if (rec && rec.blob) useUserBlob(rec.blob, rec.name); }).catch(() => {});
  }
  const userReady = loadUserTrack();

  function midi(n) { return 440 * Math.pow(2, (n - 69) / 12); }

  function ensure() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ac = new AC();
    comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master = ac.createGain();
    musicBus = ac.createGain();
    sfxBus = ac.createGain();
    musicBus.connect(master); sfxBus.connect(master);
    master.connect(comp); comp.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyVolumes();
    checkFiles();
    return true;
  }

  function applyVolumes() {
    if (!ac) return;
    const t = ac.currentTime;
    master.gain.setTargetAtTime(settings.muted ? 0 : 1, t, 0.03);
    musicBus.gain.setTargetAtTime(settings.music * 0.5, t, 0.05);
    sfxBus.gain.setTargetAtTime(settings.sfx * 0.7, t, 0.03);
    for (const el of fileTracks) if (el) el.volume = settings.muted ? 0 : settings.music;
    if (userEl) userEl.volume = settings.muted ? 0 : settings.music;
  }

  // Optional music shipped with the game: the server lists public/audio/music.mp3 and age1.mp3 … age5.mp3 if present.
  function checkFiles() {
    if (filesChecked) return;
    filesChecked = true;
    fetch('audio/tracks.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : [])).then(list => {
      const mk = (name) => { const el = new Audio('audio/' + name); el.loop = true; el.preload = 'auto'; el.volume = settings.muted ? 0 : settings.music; return el; };
      // music.mp3 plays through every age; age1.mp3 … age5.mp3 override single ages
      const all = (list || []).find(n => /^music\.(mp3|ogg|m4a)$/i.test(n));
      if (all) { const el = mk(all); for (let i = 0; i < 5; i++) fileTracks[i] = el; }
      for (const name of list || []) {
        const m = /^age([1-5])\.(mp3|ogg|m4a)$/i.exec(name);
        if (m) fileTracks[+m[1] - 1] = mk(name);
      }
      if (playing && currentAge >= 0 && fileTracks[currentAge]) startTheme(currentAge, true);
    }).catch(() => { /* offline: use generated themes */ });
  }

  // ---------- instruments ----------
  function env(g, t, a, peak, dec, sustain, rel, dur) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * sustain), t + a + dec);
    g.gain.setValueAtTime(Math.max(0.0001, peak * sustain), t + Math.max(a + dec, dur));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + dec, dur) + rel);
  }
  function tone(dest, t, freq, dur, o) {
    o = o || {};
    const osc = ac.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t + (o.slideTime || dur));
    if (o.detune) osc.detune.value = o.detune;
    let node = osc;
    if (o.vibrato) {
      const lfo = ac.createOscillator(), lg = ac.createGain();
      lfo.frequency.value = o.vibrato; lg.gain.value = freq * 0.012;
      lfo.connect(lg); lg.connect(osc.frequency); lfo.start(t); lfo.stop(t + dur + 0.6);
    }
    if (o.filter) {
      const f = ac.createBiquadFilter();
      f.type = o.filterType || 'lowpass'; f.frequency.setValueAtTime(o.filter, t);
      if (o.filterEnv) f.frequency.exponentialRampToValueAtTime(o.filterEnv, t + dur);
      f.Q.value = o.q || 0.8;
      node.connect(f); node = f;
    }
    const g = ac.createGain();
    env(g, t, o.a || 0.01, o.gain || 0.2, o.d || 0.1, o.s == null ? 0.6 : o.s, o.r || 0.08, dur);
    node.connect(g); g.connect(dest);
    osc.start(t); osc.stop(t + dur + (o.r || 0.08) + 0.7);
  }
  function noise(dest, t, dur, o) {
    o = o || {};
    const src = ac.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    src.playbackRate.value = o.rate || 1;
    const f = ac.createBiquadFilter();
    f.type = o.filterType || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 2000, t);
    if (o.freqTo) f.frequency.exponentialRampToValueAtTime(o.freqTo, t + dur);
    f.Q.value = o.q || 1;
    const g = ac.createGain();
    env(g, t, o.a || 0.002, o.gain || 0.2, o.d || dur * 0.5, o.s == null ? 0.2 : o.s, o.r || 0.05, dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + (o.r || 0.05) + 0.1);
  }
  const drum = {
    kick(d, t, v) { tone(d, t, 140, 0.18, { slideTo: 42, slideTime: 0.15, gain: 0.55 * (v || 1), d: 0.15, s: 0.01, r: 0.05 }); },
    tom(d, t, f, v) { tone(d, t, f, 0.22, { slideTo: f * 0.55, slideTime: 0.2, gain: 0.35 * (v || 1), d: 0.2, s: 0.01, r: 0.05 }); },
    snare(d, t, v) { noise(d, t, 0.14, { freq: 1800, q: 0.7, gain: 0.28 * (v || 1), d: 0.1, s: 0.05 }); tone(d, t, 220, 0.08, { slideTo: 160, gain: 0.12 * (v || 1), d: 0.06, s: 0.01 }); },
    hat(d, t, v, open) { noise(d, t, open ? 0.18 : 0.04, { filterType: 'highpass', freq: 7000, gain: 0.11 * (v || 1), d: open ? 0.15 : 0.03, s: 0.01 }); },
    shaker(d, t, v) { noise(d, t, 0.06, { filterType: 'bandpass', freq: 5200, q: 2, gain: 0.08 * (v || 1), a: 0.015, d: 0.04, s: 0.01 }); },
    clap(d, t, v) { for (let i = 0; i < 3; i++) noise(d, t + i * 0.012, 0.09, { freq: 1500, q: 1.2, gain: 0.18 * (v || 1), d: 0.07, s: 0.01 }); },
  };

  // ---------- themes (all original) ----------
  // Each theme: bpm, root (midi), scale (semitones), chord roots (scale degrees) per bar,
  // and a per-step renderer. Melodies come from a seeded generator so each loop repeats.
  const THEMES = [
    { name: 'Stone', bpm: 92, root: 57, scale: [0, 3, 5, 7, 10], prog: [0, 0, 3, 2, 0, 0, 3, 4], seed: 11, lead: 'flute', density: 0.45 },
    { name: 'Medieval', bpm: 104, root: 62, scale: [0, 2, 3, 5, 7, 9, 10], prog: [0, 6, 0, 3, 0, 6, 4, 0], seed: 23, lead: 'lute', density: 0.6 },
    { name: 'Renaissance', bpm: 116, root: 55, scale: [0, 2, 4, 5, 7, 9, 11], prog: [0, 4, 5, 2, 3, 0, 3, 4], seed: 37, lead: 'harpsi', density: 0.75 },
    { name: 'Modern', bpm: 124, root: 48, scale: [0, 2, 3, 5, 7, 8, 10], prog: [0, 0, 5, 6, 0, 0, 3, 4], seed: 41, lead: 'brass', density: 0.5 },
    { name: 'Future', bpm: 130, root: 54, scale: [0, 2, 3, 5, 7, 8, 10], prog: [0, 5, 2, 6, 0, 5, 3, 4], seed: 59, lead: 'synth', density: 0.7 },
  ];
  function seeded(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
  function noteOf(th, degree, octave) {
    const n = th.scale.length;
    const o = Math.floor(degree / n), d = ((degree % n) + n) % n;
    return th.root + 12 * (octave + o) + th.scale[d];
  }
  // pre-generate an 8-bar melody (16 steps per bar): array of {deg, len} or null
  for (const th of THEMES) {
    const R = seeded(th.seed);
    const mel = [];
    let deg = 0;
    for (let bar = 0; bar < 8; bar++) {
      const chord = th.prog[bar];
      for (let st = 0; st < 16; st++) {
        const strong = st % 4 === 0;
        const play = strong ? R() < 0.85 : R() < th.density * (st % 2 === 0 ? 0.6 : 0.3);
        if (!play) { mel.push(null); continue; }
        if (strong) {
          const tones = [chord, chord + 2, chord + 4];
          deg = tones[Math.floor(R() * 3)] + (R() < 0.3 ? th.scale.length : 0);
        } else {
          deg += R() < 0.5 ? 1 : -1;
          if (R() < 0.15) deg += R() < 0.5 ? 2 : -2;
        }
        deg = Math.max(-2, Math.min(th.scale.length * 2, deg));
        const len = strong && R() < 0.4 ? 3 : 1;
        mel.push({ deg, len });
      }
      // bars 4 and 8 repeat bars 0/1 motifs for memorability
      if (bar === 4) for (let i = 0; i < 16; i++) mel[64 + i] = mel[i];
    }
    th.melody = mel;
  }

  function playStep(th, bus, t, step, spb) {
    const bar = Math.floor(step / 16) % 8, st = step % 16;
    const chord = th.prog[bar];
    const s16 = spb / 4;
    const m = th.melody[(bar * 16 + st)];
    const ni = THEMES.indexOf(th);
    if (ni === 0) { // Stone: tribal drums, shaker, flute, drone
      if (st === 0 || st === 10) drum.tom(bus, t, 95, 1);
      if (st === 6 || st === 14) drum.tom(bus, t, 130, 0.7);
      if (st === 3 || st === 12) drum.tom(bus, t, 70, 0.8);
      if (st % 2 === 1) drum.shaker(bus, t, 0.8);
      if (st === 0) tone(bus, t, midi(noteOf(th, chord, -2)), spb * 4, { type: 'triangle', gain: 0.12, a: 0.3, d: 0.5, s: 0.7, r: 0.4 });
      if (st === 8) tone(bus, t, midi(noteOf(th, chord + 4, -2)), spb * 2, { type: 'sine', gain: 0.07, a: 0.2, s: 0.7, r: 0.3 });
      if (m) tone(bus, t, midi(noteOf(th, m.deg, 1)), s16 * m.len * 1.2, { type: 'triangle', gain: 0.12, a: 0.03, d: 0.1, s: 0.7, vibrato: 5, r: 0.12 });
    } else if (ni === 1) { // Medieval: frame drum, tambourine, lute, drone fifths
      if (st === 0 || st === 8) drum.tom(bus, t, 110, 0.9);
      if (st === 4 || st === 12) drum.hat(bus, t, 1.2, true);
      if (st % 4 === 2) drum.shaker(bus, t, 0.6);
      if (st === 0) {
        tone(bus, t, midi(noteOf(th, 0, -2)), spb * 4, { type: 'sawtooth', filter: 500, gain: 0.06, a: 0.2, s: 0.8, r: 0.3 });
        tone(bus, t, midi(noteOf(th, 4, -2)), spb * 4, { type: 'sawtooth', filter: 500, gain: 0.05, a: 0.2, s: 0.8, r: 0.3 });
      }
      if (st % 4 === 0) tone(bus, t, midi(noteOf(th, chord + (st === 8 ? 4 : 0), -1)), s16 * 2, { type: 'square', filter: 1200, filterEnv: 300, gain: 0.07, d: 0.15, s: 0.05 });
      if (m) tone(bus, t, midi(noteOf(th, m.deg, 0)), s16 * m.len, { type: 'square', filter: 2600, filterEnv: 500, gain: 0.09, d: 0.18, s: 0.08, r: 0.1 });
    } else if (ni === 2) { // Renaissance: harpsichord, walking bass, light drums
      if (st === 0) drum.kick(bus, t, 0.6);
      if (st === 8) drum.snare(bus, t, 0.5);
      if (st % 2 === 0) drum.hat(bus, t, 0.5);
      if (st % 4 === 0) tone(bus, t, midi(noteOf(th, chord + [0, 2, 4, 2][st / 4], -2)), s16 * 3.5, { type: 'triangle', gain: 0.16, d: 0.2, s: 0.5 });
      if (st % 2 === 1) tone(bus, t, midi(noteOf(th, chord + [0, 2, 4, 7][(st >> 1) % 4], 0)), s16 * 1.5, { type: 'sawtooth', filter: 3500, filterEnv: 900, gain: 0.04, d: 0.12, s: 0.05 });
      if (m) tone(bus, t, midi(noteOf(th, m.deg, 1)), s16 * m.len, { type: 'sawtooth', filter: 4200, filterEnv: 1100, gain: 0.07, d: 0.2, s: 0.08, r: 0.15 });
    } else if (ni === 3) { // Modern: marching snare, brass stabs, driving bass
      if (st === 0 || st === 8) drum.kick(bus, t, 0.9);
      if (st === 4 || st === 12) drum.snare(bus, t, 1);
      if (st === 14 || st === 15) drum.snare(bus, t, 0.45);
      if (st % 2 === 1) drum.snare(bus, t, 0.18);
      if (st % 2 === 0) tone(bus, t, midi(noteOf(th, chord, -2)), s16 * 1.6, { type: 'square', filter: 600, gain: 0.08, d: 0.1, s: 0.4 });
      if (st === 0 || st === 6 || st === 10) {
        for (const k of [0, 2, 4]) tone(bus, t, midi(noteOf(th, chord + k, 0)), s16 * 2, { type: 'sawtooth', filter: 2400, filterEnv: 700, gain: 0.045, a: 0.02, d: 0.15, s: 0.3 });
      }
      if (m) tone(bus, t, midi(noteOf(th, m.deg, 1)), s16 * m.len * 1.1, { type: 'sawtooth', filter: 1800, gain: 0.07, a: 0.03, d: 0.1, s: 0.6, vibrato: 4, r: 0.1 });
    } else { // Future: synthwave
      if (st % 4 === 0) drum.kick(bus, t, 1);
      if (st === 4 || st === 12) drum.clap(bus, t, 1);
      drum.hat(bus, t, st % 2 ? 0.7 : 0.35, st % 4 === 2);
      if (st === 0) for (const k of [0, 2, 4]) {
        tone(bus, t, midi(noteOf(th, chord + k, 0)), spb * 4, { type: 'sawtooth', detune: -8, filter: 1400, gain: 0.03, a: 0.25, d: 0.5, s: 0.7, r: 0.4 });
        tone(bus, t, midi(noteOf(th, chord + k, 0)), spb * 4, { type: 'sawtooth', detune: 8, filter: 1400, gain: 0.03, a: 0.25, d: 0.5, s: 0.7, r: 0.4 });
      }
      tone(bus, t, midi(noteOf(th, chord + [0, 2, 4, 7][st % 4], 1)), s16 * 0.9, { type: 'square', filter: 3000, filterEnv: 800, gain: 0.035, d: 0.08, s: 0.1 });
      if (st % 2 === 0) tone(bus, t, midi(noteOf(th, chord, -2)), s16 * 1.8, { type: 'sawtooth', filter: 400, gain: 0.1, d: 0.1, s: 0.5 });
      if (m && st % 2 === 0) tone(bus, t, midi(noteOf(th, m.deg, 1)), s16 * m.len * 1.4, { type: 'square', filter: 2500, gain: 0.05, a: 0.02, d: 0.1, s: 0.6, vibrato: 6, r: 0.2 });
    }
  }

  // ---------- music player ----------
  let currentAge = -1, playing = false, timer = null;
  let active = null;   // { age, gain, step, nextTime, file }
  const fading = [];

  function startTheme(age, force) {
    if (!ac) return;
    if (userEl) {
      if (active) { const old = active; old.gain.gain.setTargetAtTime(0.0001, ac.currentTime, 0.3); if (old.file) old.file.pause(); active = null; }
      currentAge = age;
      if (userEl.paused) userEl.play().catch(() => {});
      return;
    }
    if (!force && active && active.age === age) return;
    // the same file covers the new age too (music.mp3): keep it playing without a restart
    if (active && active.file && fileTracks[age] === active.file && !active.file.paused) { active.age = age; return; }
    const t = ac.currentTime;
    if (active) {
      const old = active;
      old.gain.gain.setTargetAtTime(0.0001, t, 0.5);
      if (old.file) { const el = old.file; setTimeout(() => { if (!active || active.file !== el) el.pause(); }, 2500); }
      fading.push(old);
      setTimeout(() => { old.gain.disconnect(); const i = fading.indexOf(old); if (i >= 0) fading.splice(i, 1); }, 3000);
    }
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.setTargetAtTime(1, t + 0.15, 0.4);
    g.connect(musicBus);
    active = { age, gain: g, step: 0, nextTime: t + 0.2, file: null };
    const el = fileTracks[age];
    if (el) {
      active.file = el;
      el.currentTime = 0;
      el.volume = settings.muted ? 0 : settings.music;
      el.play().catch(() => { active.file = null; });
    }
  }

  function schedule() {
    if (!ac || !active || active.file) return;
    const th = THEMES[active.age];
    const spb = 60 / th.bpm;
    const s16 = spb / 4;
    const horizon = ac.currentTime + 0.15;
    if (active.nextTime < ac.currentTime - 0.5) active.nextTime = ac.currentTime + 0.05; // tab was asleep
    while (active.nextTime < horizon) {
      const swing = (th === THEMES[1] || th === THEMES[2]) && active.step % 2 ? s16 * 0.08 : 0;
      playStep(th, active.gain, active.nextTime + swing, active.step, spb);
      active.step = (active.step + 1) % 128;
      active.nextTime += s16;
    }
  }

  // ---------- sfx ----------
  let sfxBudget = 0, sfxWindow = 0;
  function sfxOk(cost) {
    if (!ac || settings.muted || settings.sfx <= 0) return false;
    const now = ac.currentTime;
    if (now - sfxWindow > 0.1) { sfxWindow = now; sfxBudget = 0; }
    if (sfxBudget + (cost || 1) > 8) return false;
    sfxBudget += cost || 1;
    return true;
  }
  const SFX = {
    click() { if (!sfxOk()) return; tone(sfxBus, ac.currentTime, 900, 0.04, { type: 'square', gain: 0.06, d: 0.03, s: 0.01, filter: 3000 }); },
    deny() { if (!sfxOk()) return; tone(sfxBus, ac.currentTime, 180, 0.12, { type: 'square', gain: 0.06, d: 0.1, s: 0.2, filter: 900 }); },
    spawn() { if (!sfxOk()) return; const t = ac.currentTime; tone(sfxBus, t, 520, 0.06, { type: 'square', gain: 0.06, d: 0.05, s: 0.2, filter: 2500 }); tone(sfxBus, t + 0.06, 780, 0.08, { type: 'square', gain: 0.06, d: 0.07, s: 0.2, filter: 2500 }); },
    coin() { if (!sfxOk()) return; const t = ac.currentTime; tone(sfxBus, t, 1320, 0.05, { type: 'triangle', gain: 0.07, d: 0.04, s: 0.2 }); tone(sfxBus, t + 0.05, 1760, 0.09, { type: 'triangle', gain: 0.07, d: 0.08, s: 0.1 }); },
    hit(heavy) { if (!sfxOk()) return; noise(sfxBus, ac.currentTime, heavy ? 0.12 : 0.06, { freq: heavy ? 500 : 1400, q: 0.8, gain: heavy ? 0.2 : 0.12, d: 0.05, s: 0.05 }); },
    shoot(age) {
      if (!sfxOk()) return; const t = ac.currentTime;
      if (age <= 1) noise(sfxBus, t, 0.09, { freq: 2600, freqTo: 900, q: 3, gain: 0.08, d: 0.07, s: 0.05 });
      else if (age <= 3) { noise(sfxBus, t, 0.12, { filterType: 'lowpass', freq: 2400, freqTo: 300, gain: 0.16, d: 0.06, s: 0.05 }); }
      else tone(sfxBus, t, 1400, 0.12, { type: 'square', slideTo: 300, gain: 0.05, d: 0.1, s: 0.1, filter: 4000 });
    },
    boom(big) { if (!sfxOk(2)) return; const t = ac.currentTime; noise(sfxBus, t, big ? 0.6 : 0.35, { filterType: 'lowpass', freq: 900, freqTo: 80, gain: big ? 0.45 : 0.3, d: 0.3, s: 0.2, r: 0.2 }); tone(sfxBus, t, 90, 0.35, { slideTo: 35, gain: big ? 0.35 : 0.22, d: 0.3, s: 0.05 }); },
    die() { if (!sfxOk()) return; tone(sfxBus, ac.currentTime, 300, 0.14, { type: 'sawtooth', slideTo: 90, gain: 0.04, d: 0.12, s: 0.1, filter: 1200 }); },
    baseHit() { if (!sfxOk()) return; tone(sfxBus, ac.currentTime, 70, 0.2, { type: 'square', slideTo: 45, gain: 0.08, d: 0.15, s: 0.1, filter: 400 }); },
    evolve() { if (!ac) return; const t = ac.currentTime; [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => tone(sfxBus, t + i * 0.07, midi(60 + n), 0.25, { type: 'triangle', gain: 0.12, d: 0.15, s: 0.4, r: 0.2 })); noise(sfxBus, t, 0.6, { freq: 800, freqTo: 6000, q: 1, gain: 0.08, a: 0.3, d: 0.2, s: 0.3 }); },
    special(age) {
      if (!ac) return; const t = ac.currentTime;
      noise(sfxBus, t, 0.9, { freq: 300, freqTo: 3000, q: 1.5, gain: 0.14, a: 0.5, d: 0.3, s: 0.3 });
      tone(sfxBus, t, midi(48 + age * 2), 0.8, { type: 'sawtooth', slideTo: midi(72 + age * 2), slideTime: 0.7, gain: 0.06, a: 0.1, s: 0.6, filter: 2000 });
    },
    victory() { if (!ac) return; const t = ac.currentTime; [[60, 0], [64, 0.15], [67, 0.3], [72, 0.45], [67, 0.75], [72, 0.9]].forEach(([n, d], i) => { tone(sfxBus, t + d, midi(n), i === 5 ? 1.2 : 0.2, { type: 'square', gain: 0.1, d: 0.1, s: 0.6, filter: 3000, r: 0.3 }); tone(sfxBus, t + d, midi(n - 12), i === 5 ? 1.2 : 0.2, { type: 'triangle', gain: 0.12, d: 0.1, s: 0.6, r: 0.3 }); }); },
    defeat() { if (!ac) return; const t = ac.currentTime; [[67, 0], [63, 0.3], [60, 0.6], [55, 0.9]].forEach(([n, d], i) => tone(sfxBus, t + d, midi(n), i === 3 ? 1.4 : 0.3, { type: 'sawtooth', gain: 0.08, d: 0.2, s: 0.6, filter: 1400, r: 0.4 })); },
    chat() { if (!sfxOk()) return; tone(sfxBus, ac.currentTime, 1046, 0.08, { type: 'sine', gain: 0.08, d: 0.07, s: 0.2 }); },
  };

  window.EraAudio = {
    settings,
    unlock() { return ensure(); },
    setMusicAge(age) {
      if (!ensure()) return;
      currentAge = age; playing = true;
      startTheme(age);
      if (!timer) timer = setInterval(schedule, 30);
    },
    stopMusic() {
      playing = false;
      if (userEl) userEl.pause();
      if (active && ac) { active.gain.gain.setTargetAtTime(0.0001, ac.currentTime, 0.3); if (active.file) active.file.pause(); }
      active = null; currentAge = -1;
    },
    set(key, val) { settings[key] = val; save(); applyVolumes(); },
    toggleMute() { settings.muted = !settings.muted; save(); applyVolumes(); return settings.muted; },
    usingFile(age) { return !!fileTracks[age]; },
    userTrackName() { return userEl ? userName : ''; },
    userReady,
    setUserFile(file) {
      useUserBlob(file, file.name);
      ensure();
      const age = currentAge < 0 ? 0 : currentAge;
      { playing = true; startTheme(age, true); if (!timer) timer = setInterval(schedule, 30); }
      return idb('readwrite', st => st.put({ blob: file, name: file.name }, 'track')).catch(() => {});
    },
    clearUserFile() {
      if (userEl) { userEl.pause(); URL.revokeObjectURL(userEl.src); }
      userEl = null; userName = '';
      if (ac && playing) startTheme(currentAge < 0 ? 0 : currentAge, true);
      return idb('readwrite', st => st.delete('track')).catch(() => {});
    },
    get state() { return { ctx: ac ? ac.state : 'none', theme: active ? active.age : -1, file: !!(active && active.file), step: active ? active.step : 0, user: userEl ? { name: userName, playing: !userEl.paused } : null }; },
    sfx: SFX,
    themes: THEMES.map(t => t.name),
  };
})();
