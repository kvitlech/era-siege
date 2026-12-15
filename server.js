// Era Siege — authoritative game server (Express + Socket.IO).
// The simulation runs here at a fixed 20 Hz; clients only send inputs.
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const S = require('./public/shared/sim.js');

const PORT = process.env.PORT || 3000;
// Test-only: speeds up the server clock (e.g. TIME_SCALE=10). Never set in production.
const TIME_SCALE = Math.max(1, Number(process.env.TIME_SCALE) || 1);
const RECONNECT_GRACE = 30;          // seconds
const COUNTDOWN = 3;                 // seconds before a match starts
const ROOM_IDLE_TTL = 10 * 60 * 1000;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const EMOTES = ['gg', 'lol', 'wow', 'attack', 'defend', 'hi'];

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 8000, maxHttpBufferSize: 1e5 });

const startedAt = Date.now();
const rooms = new Map();             // code -> Room
let quickQueue = [];                 // socket ids waiting for quick match

app.disable('x-powered-by');
app.get('/healthz', (req, res) => res.json({ ok: true, uptime: Math.round((Date.now() - startedAt) / 1000), rooms: rooms.size, players: io.engine.clientsCount }));
app.get('/ping', (req, res) => res.type('text').send('ok'));
// Lists music files dropped into public/audio/: music.mp3 (all ages) and age1.mp3 … age5.mp3.
app.get('/audio/tracks.json', (req, res) => {
  fs.readdir(path.join(__dirname, 'public', 'audio'), (err, files) => {
    res.set('Cache-Control', 'no-store');
    res.json(err ? [] : files.filter(f => /^(age[1-5]|music)\.(mp3|ogg|m4a)$/i.test(f)).sort());
  });
});
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, p) { if (p.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache'); },
}));

function makeCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}
function token() { return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }
function cleanName(n) {
  n = String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return n || 'Player';
}
function cleanText(t) { return String(t || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 140); }

class Room {
  constructor(code) {
    this.code = code;
    this.players = [];       // { socketId, token, name, connected, discAt }
    this.status = 'waiting'; // waiting | countdown | playing | over
    this.sim = null;
    this.paused = false;
    this.countdownEnd = 0;
    this.rematch = new Set();
    this.lastActive = Date.now();
  }
  get channel() { return 'room:' + this.code; }
  info() {
    return {
      code: this.code, status: this.status, paused: this.paused,
      players: this.players.map((p, i) => ({ side: i, name: p.name, connected: p.connected })),
    };
  }
  broadcastInfo() { io.to(this.channel).emit('roomInfo', this.info()); }
  addPlayer(socket, name) {
    const p = { socketId: socket.id, token: token(), name: cleanName(name), connected: true, discAt: 0 };
    this.players.push(p);
    const side = this.players.length - 1;
    bindSocket(socket, this, side);
    return p;
  }
  startCountdown() {
    this.status = 'countdown';
    this.sim = new S.Sim();
    this.paused = false;
    this.rematch.clear();
    this.countdownEnd = Date.now() + (COUNTDOWN * 1000) / TIME_SCALE;
    this.players.forEach((p, side) => {
      const s = io.sockets.sockets.get(p.socketId);
      if (s) s.emit('matchStart', { side, code: this.code, names: this.players.map(q => q.name), countdown: COUNTDOWN, token: p.token });
    });
    this.broadcastInfo();
  }
  input(side, inp) {
    if (this.status !== 'playing' || this.paused || !this.sim) return;
    this.sim.applyInput(side, inp);
  }
  tick() {
    if (this.status === 'countdown' && Date.now() >= this.countdownEnd) this.status = 'playing';
    if (this.status !== 'playing' || this.paused) return;
    this.sim.step();
    const snap = this.sim.snapshot(this.sim.drainEvents());
    io.to(this.channel).volatile.emit('s', snap);
    if (this.sim.over) this.finish(this.sim.winner, this.sim.reason);
  }
  finish(winner, reason) {
    if (this.status === 'over') return;
    this.status = 'over';
    this.paused = false;
    if (this.sim && !this.sim.over) this.sim.end(winner, reason);
    const stats = this.sim ? this.sim.players.map(p => ({ kills: p.kills, age: p.age, spent: Math.round(p.spent) })) : [];
    io.to(this.channel).emit('matchOver', { winner, reason, stats, time: this.sim ? Math.round(this.sim.time) : 0 });
    this.broadcastInfo();
    this.lastActive = Date.now();
  }
  // called once per second
  housekeeping() {
    const now = Date.now();
    const gone = this.players.filter(p => !p.connected);
    if (this.status === 'playing' || this.status === 'countdown') {
      if (gone.length) {
        if (!this.paused) { this.paused = true; }
        const oldest = Math.min(...gone.map(p => p.discAt));
        const left = Math.max(0, Math.ceil(RECONNECT_GRACE - ((now - oldest) * TIME_SCALE) / 1000));
        io.to(this.channel).emit('paused', { waitingFor: gone.map(p => p.name), secondsLeft: left });
        if (left <= 0) {
          const loser = this.players.indexOf(gone.find(p => p.discAt === oldest));
          if (gone.length === 2) { destroyRoom(this); return; }
          this.finish(1 - loser, 'forfeit');
        }
      } else if (this.paused) {
        this.paused = false;
        io.to(this.channel).emit('resumed', {});
      }
    }
    if (this.status === 'waiting' && this.players.length && !this.players[0].connected &&
        (now - this.players[0].discAt) * TIME_SCALE > RECONNECT_GRACE * 1000) { destroyRoom(this); return; }
    if (this.players.every(p => !p.connected) && now - this.lastActive > 60 * 1000) { destroyRoom(this); return; }
    if (this.status === 'over' && now - this.lastActive > ROOM_IDLE_TTL) destroyRoom(this);
  }
}

function destroyRoom(room) {
  io.to(room.channel).emit('roomClosed', {});
  for (const p of room.players) {
    const s = io.sockets.sockets.get(p.socketId);
    if (s) { s.leave(room.channel); s.data.room = null; }
  }
  rooms.delete(room.code);
}

function bindSocket(socket, room, side) {
  socket.data.room = room.code;
  socket.data.side = side;
  socket.join(room.channel);
}

function leaveCurrent(socket) {
  quickQueue = quickQueue.filter(id => id !== socket.id);
  const room = rooms.get(socket.data.room);
  if (!room) return;
  const side = socket.data.side;
  socket.leave(room.channel);
  socket.data.room = null;
  if (room.status === 'playing' || room.status === 'countdown') room.finish(1 - side, 'forfeit');
  const p = room.players[side];
  if (p) { p.connected = false; p.discAt = Date.now(); p.left = true; }
  if (room.status === 'waiting' || room.players.every(q => !q.connected)) destroyRoom(room);
  else room.broadcastInfo();
}

function createRoomFor(sockets, names) {
  const room = new Room(makeCode());
  rooms.set(room.code, room);
  sockets.forEach((s, i) => room.addPlayer(s, names[i]));
  return room;
}

io.on('connection', (socket) => {
  socket.data.inputs = 0;
  socket.data.chats = 0;
  socket.data.name = 'Player';

  socket.on('createRoom', (msg, cb) => {
    if (typeof cb !== 'function') return;
    leaveCurrent(socket);
    const room = createRoomFor([socket], [msg && msg.name]);
    cb({ ok: true, code: room.code, side: 0, token: room.players[0].token });
    room.broadcastInfo();
  });

  socket.on('joinRoom', (msg, cb) => {
    if (typeof cb !== 'function') return;
    const code = String((msg && msg.code) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
    const room = rooms.get(code);
    if (!room) return cb({ ok: false, error: 'No room with that code.' });
    if (room.status !== 'waiting' || room.players.length >= 2) return cb({ ok: false, error: 'That room is already full.' });
    if (!room.players[0].connected) return cb({ ok: false, error: 'The host has left that room.' });
    leaveCurrent(socket);
    const p = room.addPlayer(socket, msg && msg.name);
    cb({ ok: true, code, side: 1, token: p.token });
    room.startCountdown();
  });

  socket.on('quickMatch', (msg, cb) => {
    leaveCurrent(socket);
    socket.data.name = cleanName(msg && msg.name);
    quickQueue = quickQueue.filter(id => io.sockets.sockets.has(id) && id !== socket.id);
    if (quickQueue.length) {
      const otherId = quickQueue.shift();
      const other = io.sockets.sockets.get(otherId);
      const room = createRoomFor([other, socket], [other.data.name, socket.data.name]);
      if (typeof cb === 'function') cb({ ok: true, matched: true });
      room.startCountdown();
    } else {
      quickQueue.push(socket.id);
      if (typeof cb === 'function') cb({ ok: true, matched: false });
    }
  });

  socket.on('cancelQuick', () => { quickQueue = quickQueue.filter(id => id !== socket.id); });

  socket.on('resume', (msg, cb) => {
    if (typeof cb !== 'function') return;
    const room = rooms.get(String((msg && msg.code) || ''));
    if (!room) return cb({ ok: false });
    const side = room.players.findIndex(p => p.token === (msg && msg.token));
    if (side < 0 || room.players[side].left) return cb({ ok: false });
    const p = room.players[side];
    const old = io.sockets.sockets.get(p.socketId);
    if (old && old.id !== socket.id) { old.leave(room.channel); old.data.room = null; }
    p.socketId = socket.id; p.connected = true; p.discAt = 0;
    bindSocket(socket, room, side);
    room.lastActive = Date.now();
    cb({
      ok: true, side, code: room.code, status: room.status, names: room.players.map(q => q.name),
      snap: room.sim ? room.sim.snapshot([]) : null,
    });
    room.broadcastInfo();
    socket.to(room.channel).emit('chat', { system: true, text: p.name + ' reconnected.' });
    room.housekeeping();
  });

  socket.on('input', (inp) => {
    const room = rooms.get(socket.data.room);
    if (!room || !inp || typeof inp !== 'object') return;
    if (++socket.data.inputs > 25) return;   // per-second rate limit
    room.input(socket.data.side, { t: String(inp.t), k: inp.k | 0, slot: inp.slot | 0, a: String(inp.a || '') });
  });

  socket.on('chat', (msg) => {
    const room = rooms.get(socket.data.room);
    if (!room || ++socket.data.chats > 3) return;
    const side = socket.data.side;
    const name = room.players[side] ? room.players[side].name : 'Player';
    if (msg && msg.emote && EMOTES.includes(msg.emote)) io.to(room.channel).emit('chat', { side, name, emote: msg.emote });
    else {
      const text = cleanText(msg && msg.text);
      if (text) io.to(room.channel).emit('chat', { side, name, text });
    }
  });

  socket.on('rematch', () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.status !== 'over' || room.players.length < 2) return;
    room.rematch.add(socket.data.side);
    io.to(room.channel).emit('chat', { system: true, text: room.players[socket.data.side].name + ' wants a rematch.' });
    if (room.rematch.size === 2 && room.players.every(p => p.connected)) room.startCountdown();
  });

  socket.on('leaveRoom', () => leaveCurrent(socket));

  socket.on('disconnect', () => {
    quickQueue = quickQueue.filter(id => id !== socket.id);
    const room = rooms.get(socket.data.room);
    if (!room) return;
    const p = room.players[socket.data.side];
    if (!p || p.socketId !== socket.id) return;
    p.connected = false; p.discAt = Date.now();
    room.lastActive = Date.now();
    room.broadcastInfo();
    if (room.status === 'playing' || room.status === 'countdown') {
      io.to(room.channel).emit('chat', { system: true, text: p.name + ' disconnected. Waiting ' + RECONNECT_GRACE + 's for them to return…' });
    }
    room.housekeeping();
  });
});

// Fixed-step game loop with drift correction.
const TICK_MS = 1000 / S.TICK_RATE / TIME_SCALE;
let nextTick = Date.now();
function loop() {
  const now = Date.now();
  let n = 0;
  while (now >= nextTick && n < 5) {
    for (const room of rooms.values()) {
      try { room.tick(); } catch (err) { console.error('tick error in room', room.code, err); room.finish(-1, 'error'); }
    }
    nextTick += TICK_MS;
    n++;
  }
  if (now - nextTick > 1000) nextTick = now;   // don't spiral after a long stall
  setTimeout(loop, Math.max(0, nextTick - Date.now()));
}
loop();

setInterval(() => {
  for (const room of [...rooms.values()]) room.housekeeping();
  for (const s of io.sockets.sockets.values()) { s.data.inputs = 0; s.data.chats = 0; }
}, 1000 / TIME_SCALE);

server.listen(PORT, () => console.log(`Era Siege listening on :${PORT}${TIME_SCALE > 1 ? ` (TIME_SCALE ${TIME_SCALE})` : ''}`));
