/* Era Siege — lobby, networking, vs-AI loop, overlays, chat, settings. */
(function () {
  'use strict';
  const S = window.EraSim, AI = window.EraAI, AU = window.EraAudio, G = window.EraGame;
  const $ = (id) => document.getElementById(id);
  const SESSION = 'eraSiege.session', NAME = 'eraSiege.name';

  // ---------- helpers ----------
  function store(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  function load(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }
  function msg(text) { $('lobbyMsg').textContent = text || ''; }
  function myName() {
    const n = ($('nameInput').value || '').trim().slice(0, 16) || 'Player';
    try { localStorage.setItem(NAME, n); } catch (e) { /* ignore */ }
    return n;
  }
  try { $('nameInput').value = localStorage.getItem(NAME) || ''; } catch (e) { /* ignore */ }

  let screen = 'lobby';
  function show(id) {
    screen = id;
    for (const s of ['lobby', 'waiting', 'game']) $(s).classList.toggle('hidden', s !== id);
    document.body.classList.toggle('playing', id === 'game');
    $('bgCanvas').classList.toggle('hidden', id === 'game');
    if (id === 'game') stopDemo(); else startDemo();
  }

  // unlock audio on first interaction (browsers require a gesture)
  let audioOn = false;
  window.addEventListener('pointerdown', () => {
    if (audioOn) return;
    audioOn = AU.unlock();
    if (audioOn && screen !== 'game' && demo) AU.setMusicAge(demo.age);
  }, { capture: true });

  // ---------- attract-mode demo behind the lobby ----------
  let demo = null, demoAge = Math.floor(Math.random() * 5);
  function startDemo() {
    if (demo) return;
    const age = demoAge; demoAge = (demoAge + 1) % 5;
    const sim = new S.Sim({ seed: Date.now() & 0xffff });
    for (const p of sim.players) { p.age = age; p.hp = p.maxHp = S.BASE_HP[age]; p.gold = 600 * Math.pow(2, age); p.specialCd = 20 + Math.random() * 20; }
    const bots = [new AI.Bot(0, 'normal', 3 + age), new AI.Bot(1, 'normal', 17 + age)];
    for (const b of bots) b.cfg = Object.assign({}, b.cfg, { evolveDelay: 1e9, specialMin: 3 });
    const view = new G.GameView({ canvas: $('bgCanvas'), mode: 'demo' });
    const started = Date.now();
    const timer = setInterval(() => {
      if (document.hidden) return;
      const snap0 = sim.snapshot();
      for (const b of bots) for (const i of b.think(snap0)) sim.applyInput(b.side, i);
      sim.step();
      view.push(sim.snapshot(sim.drainEvents()));
      if (sim.over || Date.now() - started > 80000) { stopDemo(); if (screen !== 'game') startDemo(); }
    }, 50);
    demo = { sim, view, timer, age };
    if (audioOn) AU.setMusicAge(age);
  }
  function stopDemo() {
    if (!demo) return;
    clearInterval(demo.timer); demo.view.destroy(); demo = null;
  }

  // ---------- modal ----------
  function openModal(title, tplId, buttons, onOpen) {
    $('modalTitle').textContent = title;
    const body = $('modalBody'); body.innerHTML = '';
    if (tplId) body.appendChild($(tplId).content.cloneNode(true));
    const bb = $('modalBtns'); bb.innerHTML = '';
    for (const b of buttons || [{ label: 'Close' }]) {
      const el = document.createElement('button');
      el.textContent = b.label; if (b.cls) el.className = b.cls;
      el.addEventListener('click', () => { if (!b.keep) closeModal(); if (b.fn) b.fn(); });
      bb.appendChild(el);
    }
    $('modal').classList.remove('hidden');
    if (onOpen) onOpen();
  }
  let onModalClose = null;
  function closeModal() { $('modal').classList.add('hidden'); if (onModalClose) { const f = onModalClose; onModalClose = null; f(); } }
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });

  function bindSettings() {
    const st = AU.settings;
    const m = $('volMusic'), s = $('volSfx'), c = $('chkMute');
    m.value = st.music; s.value = st.sfx; c.checked = st.muted;
    m.addEventListener('input', () => AU.set('music', +m.value));
    s.addEventListener('input', () => { AU.set('sfx', +s.value); AU.sfx.click(); });
    c.addEventListener('change', () => { AU.set('muted', c.checked); syncMute(); });
    const info = () => {
      const mine = AU.userTrackName();
      const files = [0, 1, 2, 3, 4].filter(i => AU.usingFile(i)).map(i => S.AGES[i]);
      $('musicInfo').textContent = mine ? 'Now playing your file: ' + mine
        : files.length ? 'Music from the game\'s audio folder is playing (' + files.join(', ') + ').'
        : 'Playing the built-in music (a new theme for each age).';
      $('btnBuiltinMusic').classList.toggle('hidden', !mine);
    };
    info();
    $('btnPickMusic').addEventListener('click', () => $('musicFile').click());
    $('musicFile').addEventListener('change', () => {
      const f = $('musicFile').files[0];
      if (!f) return;
      if (!/^audio\//.test(f.type) && !/\.(mp3|ogg|wav|m4a|aac|flac|opus)$/i.test(f.name)) { $('musicInfo').textContent = 'That file is not an audio file.'; return; }
      AU.setUserFile(f).then(info); info();
    });
    $('btnBuiltinMusic').addEventListener('click', () => { AU.clearUserFile().then(info); info(); });
  }
  function openSettings() { AU.unlock(); openModal('Sound', 'tplSettings', [{ label: 'Done', cls: 'big' }], bindSettings); }
  function syncMute() { $('btnMute').textContent = AU.settings.muted ? '🔇' : '🔊'; }
  syncMute();
  $('btnSettings').addEventListener('click', openSettings);
  $('btnHow').addEventListener('click', () => openModal('How to play', 'tplHow', [{ label: 'Got it', cls: 'big' }]));

  // ---------- game session state ----------
  let cur = null;   // { mode, view, side, names, code, ai? }

  function endCurrent() {
    if (!cur) return;
    if (cur.ai) { clearTimeout(cur.ai.timer); cur.ai.stopped = true; }
    cur.view.destroy();
    cur = null;
    hideOverlay();
    $('chatLog').innerHTML = '';
    closeChat();
  }

  function enterGame(mode, side, names, extra) {
    endCurrent();
    show('game');
    const view = new G.GameView({
      canvas: $('gameCanvas'), side, names, mode,
      onInput: (inp) => {
        if (!cur) return;
        if (cur.mode === 'online') { if (socket) socket.emit('input', inp); }
        else cur.ai.pending.push(inp);
      },
    });
    cur = Object.assign({ mode, view, side, names }, extra || {});
    $('btnSpeed').classList.toggle('hidden', mode !== 'ai');
    return cur;
  }

  // ---------- overlays ----------
  function overlay(title, sub, cls, buttons, statsNode) {
    $('ovTitle').textContent = title; $('ovTitle').className = cls || '';
    $('ovSub').textContent = sub || '';
    const st = $('ovStats'); st.innerHTML = ''; if (statsNode) st.appendChild(statsNode);
    const bb = $('ovBtns'); bb.innerHTML = '';
    for (const b of buttons || []) {
      const el = document.createElement('button');
      el.textContent = b.label; if (b.cls) el.className = b.cls;
      el.addEventListener('click', b.fn);
      bb.appendChild(el);
    }
    $('overlay').classList.remove('hidden');
  }
  function hideOverlay() { $('overlay').classList.add('hidden'); clearInterval(countdownTimer); }
  let countdownTimer = null;
  function countdown(n, done) {
    clearInterval(countdownTimer);
    let k = n;
    overlay(String(k), 'Get ready!', 'count');
    countdownTimer = setInterval(() => {
      k--;
      if (k <= 0) { clearInterval(countdownTimer); hideOverlay(); if (done) done(); if (cur) cur.view.banner('Fight!', 'Train units and hold the line.'); return; }
      $('ovTitle').textContent = String(k);
      AU.sfx.click();
    }, 1000);
  }
  const REASONS = { base: 'Base destroyed.', storm: 'The Siege Storm brought a base down.', forfeit: 'Opponent left the match.', error: 'The match ended due to a server error.' };
  function gameOver(winner, reason, stats, time) {
    if (!cur) return;
    const me = cur.side;
    const won = winner === me;
    const title = winner < 0 ? 'Match over' : won ? 'Victory!' : 'Defeat';
    let sub = REASONS[reason] || '';
    if (reason === 'forfeit') sub = won ? 'Your opponent forfeited.' : 'You left or ran out of reconnect time.';
    sub += time ? '  ·  ' + G.fmtTime(time) : '';
    if (winner >= 0) { if (won) AU.sfx.victory(); else AU.sfx.defeat(); }
    let grid = null;
    if (stats && stats.length === 2) {
      grid = document.createElement('div'); grid.style.display = 'contents';
      const cells = ['', 'You', 'Enemy', 'Age', S.AGES[stats[me].age], S.AGES[stats[1 - me].age], 'Kills', stats[me].kills, stats[1 - me].kills, 'Gold spent', stats[me].spent, stats[1 - me].spent];
      cells.forEach((c, i) => { const d = document.createElement('div'); d.textContent = c; if (i < 3 || i % 3 === 0) d.className = 'h'; grid.appendChild(d); });
    }
    const buttons = cur.mode === 'online'
      ? [{ label: 'Rematch', cls: 'big', fn: (e) => { if (socket) socket.emit('rematch'); e.target.disabled = true; e.target.textContent = 'Waiting for opponent…'; } }, { label: 'Lobby', fn: toLobby }]
      : [{ label: 'Play again', cls: 'big', fn: () => startAI(cur.ai.diff) }, { label: 'Lobby', fn: toLobby }];
    overlay(title, sub, winner < 0 ? '' : won ? 'win' : 'lose', buttons, grid);
    if (cur.mode === 'ai' && winner >= 0) setTimeout(() => cur && cur.view.addChat({ side: 1, name: cur.names[1], emote: 'gg' }), 900);
  }

  function toLobby() {
    if (cur && cur.mode === 'online' && socket) socket.emit('leaveRoom');
    store(SESSION, null);
    endCurrent();
    show('lobby');
  }

  // ---------- vs AI ----------
  function startAI(diff) {
    AU.unlock();
    const H = S.HANDICAP[diff] || S.HANDICAP.normal;
    const sim = new S.Sim({ goldMult: [1, H.gold], xpMult: [1, H.xp] });
    const bot = new AI.Bot(1, diff, (Math.random() * 1e9) | 0);
    const label = diff[0].toUpperCase() + diff.slice(1);
    const g = enterGame('ai', 0, [myName(), 'AI · ' + label]);
    let speed = 1;
    try { speed = localStorage.getItem('eraSiege.speed') === '2' ? 2 : 1; } catch (e) { /* ignore */ }
    const ai = { sim, bot, diff, pending: [], timer: null, paused: true, stopped: false, next: 0, speed };
    g.ai = ai;
    g.view.setSpeed(speed);
    syncSpeed();
    g.view.push(sim.snapshot([]));
    function loop() {
      if (ai.stopped) return;
      const TICK = 1000 / S.TICK_RATE / ai.speed;
      const now = performance.now();
      if (ai.paused || document.hidden || !$('modal').classList.contains('hidden')) { ai.next = now + TICK; ai.timer = setTimeout(loop, 100); return; }
      let n = 0;
      while (now >= ai.next && n < 8) {
        for (const inp of ai.pending.splice(0)) sim.applyInput(0, inp);
        const snap0 = sim.snapshot();
        for (const inp of bot.think(snap0)) sim.applyInput(1, inp);
        sim.step();
        g.view.push(sim.snapshot(sim.drainEvents()));
        ai.next += TICK; n++;
        if (sim.over) {
          const stats = sim.players.map(p => ({ kills: p.kills, age: p.age, spent: Math.round(p.spent) }));
          setTimeout(() => gameOver(sim.winner, sim.reason, stats, Math.round(sim.time)), 900);
          return;
        }
      }
      if (now - ai.next > 1000) ai.next = now;
      ai.timer = setTimeout(loop, Math.max(0, ai.next - performance.now()));
    }
    countdown(3, () => { ai.paused = false; ai.next = performance.now(); });
    loop();
  }
  function syncSpeed() {
    const sp = cur && cur.ai ? cur.ai.speed : 1;
    $('btnSpeed').textContent = sp + '×';
    $('btnSpeed').classList.toggle('fast', sp === 2);
  }
  function toggleSpeed() {
    if (!cur || !cur.ai) return;
    const ai = cur.ai;
    ai.speed = ai.speed === 2 ? 1 : 2;
    ai.next = performance.now();
    cur.view.setSpeed(ai.speed);
    try { localStorage.setItem('eraSiege.speed', String(ai.speed)); } catch (e) { /* ignore */ }
    syncSpeed();
    AU.sfx.click();
    cur.view.banner(ai.speed === 2 ? 'Speed 2×' : 'Speed 1×', ai.speed === 2 ? 'Everything runs twice as fast.' : 'Back to normal speed.');
  }
  $('btnSpeed').addEventListener('click', toggleSpeed);
  document.querySelectorAll('[data-diff]').forEach(b => b.addEventListener('click', () => startAI(b.dataset.diff)));
  document.addEventListener('visibilitychange', () => {
    if (cur && cur.mode === 'ai' && document.hidden) cur.view.banner('Paused', 'The AI waits while this tab is hidden.');
  });

  // ---------- online ----------
  let socket = null, wasConnected = false;
  const onlineBtns = ['btnQuick', 'btnCreate', 'btnJoin'];
  function setOnline(ok, text) {
    for (const id of onlineBtns) $(id).disabled = !ok;
    $('netStatus').textContent = text;
  }
  const params = new URLSearchParams(location.search);
  let pendingJoin = (params.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  if (pendingJoin) { $('codeInput').value = pendingJoin; history.replaceState(null, '', location.pathname); }

  if (typeof window.io === 'function') {
    setOnline(false, 'Connecting to server…');
    socket = window.io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });
    socket.on('connect', () => {
      wasConnected = true;
      setOnline(true, 'Connected · ready to play online');
      const sess = load(SESSION);
      if (sess && sess.code && sess.token) {
        socket.emit('resume', sess, (res) => {
          if (!res || !res.ok) { store(SESSION, null); if (cur && cur.mode === 'online') { endCurrent(); show('lobby'); msg('That match is no longer available.'); } return; }
          if (res.status === 'waiting') { showWaiting(res.code); return; }
          if (res.status === 'over') { store(SESSION, null); if (cur && cur.mode === 'online') return; show('lobby'); return; }
          if (!cur || cur.mode !== 'online' || cur.code !== res.code) enterGame('online', res.side, res.names, { code: res.code });
          hideOverlay();
          if (res.snap) cur.view.reset(res.snap);
          cur.view.addChat({ system: true, text: 'Reconnected.' });
        });
      } else if (pendingJoin) {
        const code = pendingJoin; pendingJoin = '';
        joinRoom(code);
      }
    });
    socket.on('disconnect', () => {
      setOnline(false, 'Connection lost — reconnecting…  (vs AI still works)');
      if (cur && cur.mode === 'online' && $('overlay').classList.contains('hidden')) overlay('Reconnecting…', 'Lost connection to the server. Hold on — you have 30 seconds.', '');
    });
    socket.on('connect_error', () => { if (!wasConnected) setOnline(false, 'Server unreachable — vs AI still works offline.'); });

    socket.on('matchStart', (m) => {
      store(SESSION, { code: m.code, token: m.token });
      const g = enterGame('online', m.side, m.names, { code: m.code });
      g.view.addChat({ system: true, text: `Match on! You defend the left base — ${m.names[1 - m.side]} attacks from the right.` });
      countdown(m.countdown || 3);
    });
    socket.on('s', (snap) => { if (cur && cur.mode === 'online') cur.view.push(snap); });
    socket.on('paused', (p) => {
      if (!cur || cur.mode !== 'online') return;
      const who = (p.waitingFor || []).join(', ');
      overlay('Paused', `Waiting for ${who} to reconnect… ${p.secondsLeft}s`, '');
    });
    socket.on('resumed', () => { if (cur) { hideOverlay(); cur.view.banner('Resumed', 'Both players are back.'); } });
    socket.on('matchOver', (m) => { setTimeout(() => gameOver(m.winner, m.reason, m.stats, m.time), m.reason === 'forfeit' ? 0 : 900); });
    socket.on('chat', (m) => { if (cur && cur.mode === 'online') cur.view.addChat(m); });
    socket.on('roomInfo', (info) => {
      if (screen === 'waiting' && info.status === 'waiting') $('roomCode').textContent = info.code;
    });
    socket.on('roomClosed', () => {
      store(SESSION, null);
      if (screen === 'waiting' || (cur && cur.mode === 'online')) { endCurrent(); show('lobby'); msg('The room was closed.'); }
    });
  } else {
    setOnline(false, 'Offline — vs AI works without a connection.');
  }

  function showWaiting(code, searching) {
    show('waiting');
    $('waitTitle').textContent = searching ? 'Finding an opponent' : 'Room created';
    $('waitSub').textContent = searching ? 'You will be matched with the next player who presses Quick match.' : 'Share this code with your opponent:';
    $('roomCode').classList.toggle('hidden', !!searching);
    $('btnCopy').classList.toggle('hidden', !!searching);
    $('roomCode').textContent = code || '';
    $('waiting').dataset.searching = searching ? '1' : '';
  }
  function joinRoom(code) {
    code = (code || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (code.length !== 5) { msg('Room codes are 5 letters.'); return; }
    msg('Joining ' + code + '…');
    socket.emit('joinRoom', { code, name: myName() }, (res) => {
      if (!res || !res.ok) { msg(res && res.error ? res.error : 'Could not join.'); return; }
      msg('');
      store(SESSION, { code: res.code, token: res.token });
    });
  }
  $('btnCreate').addEventListener('click', () => {
    AU.unlock(); msg('');
    socket.emit('createRoom', { name: myName() }, (res) => {
      if (!res || !res.ok) { msg('Could not create a room.'); return; }
      store(SESSION, { code: res.code, token: res.token });
      showWaiting(res.code);
    });
  });
  $('btnJoin').addEventListener('click', () => { AU.unlock(); joinRoom($('codeInput').value); });
  $('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { AU.unlock(); joinRoom($('codeInput').value); } });
  $('codeInput').addEventListener('input', () => { $('codeInput').value = $('codeInput').value.toUpperCase().replace(/[^A-Z]/g, ''); });
  $('btnQuick').addEventListener('click', () => {
    AU.unlock(); msg('');
    showWaiting('', true);
    socket.emit('quickMatch', { name: myName() }, () => {});
  });
  $('btnCancelWait').addEventListener('click', () => {
    if (socket) socket.emit($('waiting').dataset.searching ? 'cancelQuick' : 'leaveRoom');
    store(SESSION, null);
    show('lobby');
  });
  $('btnCopy').addEventListener('click', () => {
    const url = location.origin + location.pathname + '?room=' + $('roomCode').textContent;
    const done = () => { $('btnCopy').textContent = 'Copied!'; setTimeout(() => { $('btnCopy').textContent = 'Copy invite link'; }, 1500); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => prompt('Copy this link:', url));
    else prompt('Copy this link:', url);
  });

  // ---------- chat ----------
  function openChat() { $('chatBox').classList.remove('hidden'); $('game').classList.add('chatting'); $('chatInput').focus(); }
  function closeChat() { $('chatBox').classList.add('hidden'); $('game').classList.remove('chatting'); $('chatInput').blur(); }
  function sendChat(m) {
    if (!cur) return;
    if (cur.mode === 'online') { if (socket) socket.emit('chat', m); return; }
    cur.view.addChat(Object.assign({ side: 0, name: cur.names[0] }, m));
    if (m.emote && Math.random() < 0.6) {
      const replies = { gg: 'gg', hi: 'hi', attack: 'defend', defend: 'attack', lol: 'lol', wow: 'wow' };
      setTimeout(() => cur && cur.view.addChat({ side: 1, name: cur.names[1], emote: replies[m.emote] || 'gg' }), 700 + Math.random() * 900);
    }
  }
  $('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('chatInput').value.trim();
    if (t) sendChat({ text: t });
    $('chatInput').value = '';
    closeChat();
  });
  $('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeChat(); e.stopPropagation(); });
  document.querySelectorAll('[data-emote]').forEach(b => b.addEventListener('click', () => { sendChat({ emote: b.dataset.emote }); closeChat(); }));
  $('btnChat').addEventListener('click', () => ($('chatBox').classList.contains('hidden') ? openChat() : closeChat()));

  // ---------- in-game menu ----------
  function openMenu() {
    if (!cur) return;
    const btns = [{ label: 'Resume', cls: 'big' }, { label: 'Sound', fn: () => setTimeout(openSettings, 0) }, { label: 'How to play', fn: () => setTimeout(() => openModal('How to play', 'tplHow', [{ label: 'Back', cls: 'big' }]), 0) }];
    btns.push({ label: cur.mode === 'online' ? 'Surrender' : 'Quit to lobby', fn: () => {
      if (cur && cur.mode === 'online' && cur.view.latest && !cur.view.latest.o) {
        setTimeout(() => openModal('Surrender?', null, [{ label: 'Yes, surrender', fn: toLobby }, { label: 'Keep fighting', cls: 'big' }]), 0);
      } else toLobby();
    } });
    openModal(cur.mode === 'ai' ? 'Paused' : 'Menu', null, btns);
  }
  $('btnMenu').addEventListener('click', openMenu);
  $('btnMute').addEventListener('click', () => { AU.unlock(); AU.toggleMute(); syncMute(); });
  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape') { if (!$('modal').classList.contains('hidden')) closeModal(); else if (screen === 'game') openMenu(); }
    else if (screen === 'game' && e.key === 'Enter') { e.preventDefault(); openChat(); }
    else if (e.key.toLowerCase() === 'm' && screen === 'game') { AU.unlock(); AU.toggleMute(); syncMute(); }
    else if (e.key.toLowerCase() === 'f' && screen === 'game') toggleSpeed();
  });

  // ---------- offline support ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  show('lobby');
  window.EraMain = { startAI, get current() { return cur; }, get socket() { return socket; } };
})();
