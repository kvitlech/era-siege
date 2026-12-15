# Era Siege

An original real-time lane strategy game for the browser. Two bases face each other across a single lane; train units, build turrets, evolve through five ages and destroy the enemy base. Play online against a friend (room code or quick match) or against the AI (easy / normal / hard), which runs entirely in your browser and works offline.

Inspired by the gameplay of classic 2000s Flash lane-strategy games. All code, art, music and sound are original: the art is drawn with canvas shapes and the music and sound effects are synthesized live with the Web Audio API.

## Run it locally

Requires Node.js 18 or newer.

```bash
npm install && npm start
```

Then open http://localhost:3000. To play online with yourself, open it in two browser windows (or on two devices on the same network using your computer's IP address, e.g. `http://192.168.1.20:3000`).

| Command | What it does |
|---|---|
| `npm start` | Starts the game server on `PORT` (default 3000) |
| `npm test` | Starts a sped-up server and runs two headless clients through a full match, reconnect, rematch, quick match and forfeit |
| `npm run balance` | Simulates 20 bot-vs-bot matches and prints match lengths |

Endpoints: `GET /healthz` (JSON status for Render), `GET /ping` (plain `ok` for keep-awake pingers).

## How to play

- **Gold** trickles in slowly and comes from kills. Spend it on units and turrets.
- **XP** comes from kills and damage dealt. Spend it to **evolve**: Stone Age → Medieval → Renaissance → Modern → Future. Each age unlocks new units, a new turret, a new special ability and a base with more HP.
- Every age has three units: **melee**, **ranged** and **heavy**, each with its own cost, HP, damage, range, speed and training time. Up to 5 units can wait in the training queue.
- **Turrets:** your base has 4 turret spots. The first is open; the other three are unlocked with gold (300 / 1200 / 4000). Each age offers 3 turret types — fast and cheap, long range, or heavy splash. Sell a turret for half its price to replace it with a newer one.
- **Special ability** (one per age, 75 s cooldown): Meteor Shower, Arrow Rain, Cannon Barrage, Airstrike, Orbital Laser. It targets the enemy army.
- **Win** by destroying the enemy base. From 11:00 the **Siege Storm** starts: both bases crumble at a growing rate, faster for whoever has been pushed back into their own half, so every match ends — typically in 8–15 minutes.
- Online, both players see their own base on the left in blue.

### Controls

| Key | Action |
|---|---|
| `1` `2` `3` | Train melee / ranged / heavy |
| `E` | Evolve to the next age |
| `Q` | Use the special ability |
| `Z` `X` `C` `V` | Open turret spot 1–4 (build, unlock or sell) |
| `←` `→` or `A` `D` | Scroll the battlefield (you can also drag it or click the minimap) |
| `Enter` | Chat (quick emotes are in the chat box) |
| `F` | Toggle 1× / 2× game speed (vs AI only) |
| `M` | Mute |
| `Esc` | Menu (pauses vs AI) |

Everything is also clickable / tappable. On tablets, play in landscape.

### Online play

- **Create room** gives you a 5-letter code (and an invite link). Your friend enters it under **Join**.
- **Quick match** pairs you with the next player who presses it.
- If someone disconnects, the match pauses and they have **30 seconds** to come back (just reload the page or let it reconnect). After that they forfeit.
- After a match both players can press **Rematch**.

## Custom music

Each age has its own generated looping theme that changes when you evolve.

**Play a file from your own device:** open **Sound settings** (lobby) or **☰ → Sound** (in game), click **Play a music file from this device** and pick an audio file. It plays in your browser only, is never uploaded, and is remembered next time. **Use built-in music** switches back.

**Ship music with the game for everyone:** put `music.mp3` in `public/audio/` to play one track through the whole match, or use one file per age named

```
public/audio/age1.mp3   (Stone Age)
public/audio/age2.mp3   (Medieval)
public/audio/age3.mp3   (Renaissance)
public/audio/age4.mp3   (Modern)
public/audio/age5.mp3   (Future)
```

into `public/audio/` (`.ogg` and `.m4a` also work). Any age without a file keeps its generated theme. Only use music you own or that is licensed for this (for example CC0), and list it in [CREDITS.md](CREDITS.md). Commit and push the files to deploy them.

Volume sliders for music and sound effects, plus a mute toggle, are under **Sound settings** (lobby) or the in-game menu, and are saved in your browser.

## How it works

- `server.js` — Express + Socket.IO. Runs every match's simulation at a fixed 20 Hz tick and broadcasts compact state snapshots. Clients only send inputs (train, turret, evolve, special), which the server validates.
- `public/shared/sim.js` — the game simulation and all balance numbers. The same file runs on the server and in the browser (vs AI).
- `public/shared/ai.js` — the AI. It reads snapshots and returns inputs, so it drives vs-AI mode and the headless test clients.
- `public/js/game.js` — rendering: interpolates between snapshots ~110 ms behind the newest one so movement stays smooth, plus effects and the HUD.
- `public/js/art.js` — all units, bases, turrets, backgrounds and effects, drawn with canvas shapes.
- `public/js/audio.js` — procedural music (one theme per age) and synthesized sound effects.
- `public/js/main.js` — lobby, rooms, reconnect, chat, overlays, vs-AI loop.
- `public/sw.js` — caches the game so vs AI also loads offline after your first visit.

No build step and no front-end framework.

**Note:** match state lives in server memory. A server restart or redeploy ends any matches in progress.

## Deploying (Render)

1. On render.com: **New → Web Service**, connect this GitHub repo.
2. Runtime **Node**, Build command `npm install`, Start command `npm start`, Instance type **Free**, Health check path `/healthz`.
3. Create. Every push to `main` redeploys automatically.

Free Render instances sleep after 15 minutes without traffic. `.github/workflows/keep-awake.yml` pings `/ping` every 10 minutes so the server stays up during play. GitHub's scheduled runs can be delayed, so treat it as best effort. Set the repo variable `RENDER_URL` (Settings → Secrets and variables → Actions → Variables) if your Render URL differs from the default in the workflow.

## License

MIT for the code. See [CREDITS.md](CREDITS.md) for audio.
