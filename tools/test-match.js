// End-to-end test: starts the server (sped up with TIME_SCALE), connects two
// headless Socket.IO clients that play each other with the AI, and checks that
// rooms, inputs, chat, reconnect, quick match and forfeit all work and that a
// full match finishes without errors.
// Usage: node tools/test-match.js   (env: SCALE=10 PORT=3999)
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const { io } = require('socket.io-client');
const S = require('../public/shared/sim.js');
const { Bot } = require('../public/shared/ai.js');

const PORT = +process.env.PORT || 3999;
const SCALE = +process.env.SCALE || 10;
const URL = `http://localhost:${PORT}`;
const results = [];
function ok(name, cond, extra) { results.push([cond ? 'PASS' : 'FAIL', name, extra || '']); console.log((cond ? '  ✔ ' : '  ✘ ') + name + (extra ? '  — ' + extra : '')); if (!cond) process.exitCode = 1; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const once = (sock, ev, ms = 15000) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout waiting for ' + ev)), ms); sock.once(ev, d => { clearTimeout(t); res(d); }); });
const call = (sock, ev, data) => new Promise(res => sock.emit(ev, data, res));

function client(name) {
  const c = io(URL, { transports: ['websocket'], reconnection: false, forceNew: true });
  c.name = name; c.snaps = 0; c.errors = []; c.chats = []; c.last = null; c.inputs = 0;
  c.on('s', s => { c.snaps++; c.last = s; if (c.bot) for (const inp of c.bot.think(s)) { c.emit('input', inp); c.inputs++; } });
  c.on('chat', m => c.chats.push(m));
  c.on('connect_error', e => c.errors.push(e.message));
  return c;
}

(async () => {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT, TIME_SCALE: SCALE }), stdio: ['ignore', 'pipe', 'pipe'] });
  let serverErr = '';
  server.stderr.on('data', d => { serverErr += d; process.stderr.write('[server] ' + d); });
  await new Promise(r => server.stdout.once('data', r));
  const t0 = Date.now();
  try {
    console.log(`Server up on ${PORT} (TIME_SCALE ${SCALE})`);
    const hz = await fetch(URL + '/healthz').then(r => r.json());
    ok('/healthz returns ok', hz.ok === true);
    ok('/ping returns ok', (await fetch(URL + '/ping').then(r => r.text())) === 'ok');
    ok('index.html served', (await fetch(URL + '/').then(r => r.text())).includes('Era Siege'));
    ok('socket.io client script served', (await fetch(URL + '/socket.io/socket.io.js')).ok);
    const tracks = await fetch(URL + '/audio/tracks.json').then(r => r.json());
    ok('custom music list endpoint works', Array.isArray(tracks), JSON.stringify(tracks));

    // --- room create / join ---
    const A = client('Alice'), B = client('Bob');
    await Promise.all([once(A, 'connect'), once(B, 'connect')]);
    const created = await call(A, 'createRoom', { name: 'Alice' });
    ok('create room gives a 5-letter code', created.ok && /^[A-Z]{5}$/.test(created.code), created.code);
    const bad = await call(B, 'joinRoom', { code: 'ZZZZZ', name: 'Bob' });
    ok('joining a bad code is rejected', !bad.ok, bad.error);
    const startA = once(A, 'matchStart'), startB = once(B, 'matchStart');
    const joined = await call(B, 'joinRoom', { code: created.code.toLowerCase(), name: 'Bob' });
    ok('join room by code (case-insensitive)', joined.ok && joined.side === 1);
    const [msA, msB] = await Promise.all([startA, startB]);
    ok('both clients get matchStart with sides 0/1', msA.side === 0 && msB.side === 1, msA.names.join(' vs '));
    const C = client('Carol'); await once(C, 'connect');
    const full = await call(C, 'joinRoom', { code: created.code, name: 'Carol' });
    ok('third player cannot join a full room', !full.ok, full.error);
    C.close();

    A.bot = new Bot(0, 'normal', 11);
    B.bot = new Bot(1, 'hard', 22);
    await once(A, 's', 10000);
    ok('snapshots streaming', A.snaps > 0);

    // chat + emote
    A.emit('chat', { text: 'good luck <b>have fun</b>' });
    B.emit('chat', { emote: 'gg' });
    B.emit('chat', { emote: 'not-an-emote' });
    await sleep(300);
    ok('chat text relayed to opponent', B.chats.some(m => m.text === 'good luck <b>have fun</b>' && m.name === 'Alice'));
    ok('emote relayed, unknown emote dropped', A.chats.filter(m => m.emote).length === 1 && A.chats.some(m => m.emote === 'gg'));

    // inputs are validated: spam evolve with no XP does nothing
    A.emit('input', { t: 'evolve' }); A.emit('input', { t: 'hack', k: 99 });
    A.emit('input', { t: 'turret', slot: 3, a: 'buy', k: 0 });   // locked spot: must be ignored

    // --- reconnect mid-match ---
    await sleep(15000 / SCALE * 4);   // a minute of game time
    const tBefore = A.last.t;
    const tokenB = msB.token;
    B.close();
    const paused = await once(A, 'paused', 5000);
    ok('opponent disconnect pauses the match', paused.secondsLeft <= 30 && paused.waitingFor.includes('Bob'), paused.secondsLeft + 's left');
    await sleep(1500 / SCALE * 2);
    const tPaused = A.last.t;
    await sleep(300);
    ok('simulation frozen while paused', A.last.t === tPaused);
    const B2 = client('Bob2');
    await once(B2, 'connect');
    const resumedA = once(A, 'resumed', 5000);
    const res = await call(B2, 'resume', { code: created.code, token: tokenB });
    ok('reconnect with token within grace period', res.ok && res.side === 1 && res.snap && res.snap.t >= tBefore);
    const badRes = await call(client('Mallory'), 'resume', { code: created.code, token: 'nope' });
    ok('resume with a wrong token is refused', !badRes.ok);
    B2.bot = new Bot(1, 'hard', 23);
    await resumedA;
    const tRes = A.last.t; await sleep(400);
    ok('match resumes after reconnect', A.last.t > tRes);

    // --- play to the end ---
    const overA = once(A, 'matchOver', 30 * 60 * 1000 / SCALE), overB = once(B2, 'matchOver', 30 * 60 * 1000 / SCALE);
    const [oA, oB] = await Promise.all([overA, overB]);
    const mins = (oA.time / 60).toFixed(1);
    ok('match finished for both clients with the same result', oA.winner === oB.winner && oA.winner >= 0, `winner side ${oA.winner} by ${oA.reason} after ${mins} game-min`);
    ok('match length within 4–16 game minutes', oA.time >= 240 && oA.time <= 16 * 60, mins + ' min');
    ok('final snapshot reports game over', A.last && A.last.o && A.last.o[0] === oA.winner);
    const fin = A.last.p;
    ok('turret spots unlocked / turrets built', fin.some(p => p.sl > 1) && fin.some(p => p.tu.some(t => t >= 0)), fin.map(p => `spots ${p.sl}, turrets ${p.tu.join(',')}`).join(' | '));
    ok('both players evolved during the match', oA.stats.every(s => s.age >= 2), oA.stats.map(s => S.AGES[s.age]).join(' / '));
    ok('clients sent inputs', A.inputs > 50 && B2.inputs > 20, `${A.inputs} / ${B2.inputs}`);

    // rematch
    const rsA = once(A, 'matchStart'), rsB = once(B2, 'matchStart');
    A.emit('rematch'); B2.emit('rematch');
    await Promise.all([rsA, rsB]);
    ok('rematch starts a new match in the same room', true);
    A.bot = null; B2.bot = null;
    // surrender (leave) during a match -> forfeit win for the other side
    await sleep(4000 / SCALE + 300);
    const fo = once(B2, 'matchOver', 5000);
    A.emit('leaveRoom');
    const f = await fo;
    ok('leaving mid-match forfeits to the opponent', f.winner === 1 && f.reason === 'forfeit');
    A.close(); B2.close();

    // --- quick match + disconnect forfeit after grace ---
    const Q1 = client('Q1'), Q2 = client('Q2');
    await Promise.all([once(Q1, 'connect'), once(Q2, 'connect')]);
    const q1s = once(Q1, 'matchStart'), q2s = once(Q2, 'matchStart');
    const r1 = await call(Q1, 'quickMatch', { name: 'Q1' });
    ok('first quick-match player waits', r1.ok && !r1.matched);
    const r2 = await call(Q2, 'quickMatch', { name: 'Q2' });
    ok('second quick-match player is paired', r2.ok && r2.matched);
    const [qa] = await Promise.all([q1s, q2s]);
    ok('quick match creates a room', /^[A-Z]{5}$/.test(qa.code), qa.code);
    await sleep(4000 / SCALE + 300);
    const qOver = once(Q1, 'matchOver', (40 * 1000) / SCALE + 5000);
    Q2.close();
    const qo = await qOver;
    ok('disconnect beyond the 30s grace forfeits', qo.winner === 0 && qo.reason === 'forfeit');
    Q1.close();

    await sleep(300);
    const hz2 = await fetch(URL + '/healthz').then(r => r.json());
    ok('no server errors logged', serverErr.trim() === '', serverErr.slice(0, 200));
    ok('client connection errors: none', [A, B, B2, Q1, Q2].every(c => c.errors.length === 0));
    console.log(`rooms still open: ${hz2.rooms}`);
  } catch (err) {
    ok('test run completed', false, err.stack);
  } finally {
    server.kill();
    const pass = results.filter(r => r[0] === 'PASS').length;
    console.log(`\n${pass}/${results.length} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    setTimeout(() => process.exit(process.exitCode || 0), 200);
  }
})();
