<div align="center">

<br/>

# ♛ Chess Master — Realtime Multiplayer Chess

**An animated, real-time multiplayer chess game powered by Node.js, Socket.IO, chess.js, anime.js, Stockfish AI, and Firebase.**

</div>

---

## ✨ Features

- ⚡ **Snappy Physics Animations** — Spring-eased piece movement (`anime.js v4`), destination impact rings, capture spark bursts & board micro-shake, check edge-flash + king bounce, castling rook stagger, and checkmate confetti (`canvas-confetti`).
- 🎨 **Customizable Board & Pieces** — 4 board themes (`Classic`, `Walnut`, `Ice`, `Midnight`), 4 Lichess SVG piece sets (`Cburnett`, `Merida`, `Alpha`, `Maestro`), 3 animation speeds (`Turbo`, `Snappy`, `Smooth`), and live `+N` material advantage badges.
- 🔊 **Real Tournament Audio** — `Howler.js` sound engine using local Lichess standard MP3 sounds for moves, captures, castling, check, victory, and errors.
- 🔐 **Google Sign-In & Player Profiles** — Firebase Authentication (`GoogleAuthProvider`) + Cloud Firestore profiles with ELO rating (`K=32`) and Win/Loss/Draw stats.
- 🏠 **Rooms, Matchmaking & Clocks** — Quick Match by time control (`1+0`, `5+0`, `10+0`, `30+0`), shareable private friend rooms (`/game/:roomId`), in-game chat + quick-chat presets, resign, draw offers, rematch with color swap, and 30s reconnect grace period.
- 🤖 **Master Ammar (Magnus-Style AI Opponent & Live Coach)** — Stockfish (`Skill Level 20`, `Contempt = 24`, `MultiPV = 3`, curated Magnus opening book) paired with Gemini (`gemini-3.5-flash-lite`) via `/api/coach` to play relentlessly to win while coaching every move, highlighting `💡 Best Move`, offering `↩ Retry Move`, and answering mid-game questions.
- 🔍 **Game Review & Engine Eval** — Step-by-step match replay (`/review/:gameId`), live ECO opening detection (`chess-openings`), PGN export, and toggleable Stockfish evaluation bar + best-move highlight.
- 📱 **Installable PWA** — `manifest.json` + service worker (`sw.js`) for desktop/mobile installation, plus keyboard shortcuts (`F` flip, `M` mute, `Esc` cancel).

---

## 🗂️ Project Structure

```
chess.com/
├── app.js                         # Express server, routes, Socket.IO bootstrap
├── config/firebase-admin.js       # Firebase Admin SDK (file or env JSON)
├── middleware/requireAuth.js      # Bearer ID token verification middleware
├── socket/roomManager.js          # Room, GameTimer, matchmaking, ELO & Firestore save
├── firestore.rules                # Production Cloud Firestore security rules
├── firebase.json / .firebaserc    # Firebase project configuration
├── tests/roomManager.test.js      # Node built-in test suite
├── views/
│   ├── landing.ejs                # Cinematic Google login & quick practice entry
│   ├── lobby.ejs                  # Player stats, Quick Match, AI, Private Room, History
│   ├── game.ejs                   # Authenticated match room (clocks, chat, resign/draw)
│   ├── index.ejs                  # Practice multiplayer board (/play)
│   └── review.ejs                 # Game replay viewer + Stockfish eval bar
└── Public/
    ├── css/game.css               # Themes, animations, timers, overlays
    ├── Javascripts/
    │   ├── chessGame.js           # Board UI, physics, sounds, Stockfish AI client
    │   ├── firebase-client.js     # Client Auth + Firestore profile/history queries
    │   ├── lobby.js               # Matchmaking & recent games
    │   ├── review.js              # Replay controller & engine eval bar
    │   └── vendor/stockfish.js    # Local Stockfish Web Worker
    ├── sounds/                    # Local MP3 sound effects
    ├── images/icon.svg            # PWA app icon
    ├── manifest.json              # PWA manifest
    └── sw.js                      # Service worker
```

---

## ⚙️ Getting Started

### 1. Install dependencies
```bash
npm install
```

### 2. Configure `.env`
Create `.env` in the project root:
```env
PORT=3000
SESSION_SECRET=change_me
FIREBASE_SERVICE_ACCOUNT_PATH=./firebase-service-account.json
# Or for cloud hosting, set FIREBASE_SERVICE_ACCOUNT_JSON (raw JSON or base64)

FIREBASE_API_KEY=...
FIREBASE_AUTH_DOMAIN=...
FIREBASE_PROJECT_ID=...
FIREBASE_STORAGE_BUCKET=...
FIREBASE_MESSAGING_SENDER_ID=...
FIREBASE_APP_ID=...
```
*(Place your Firebase service account JSON at `./firebase-service-account.json` to enable server-side Firestore match & ELO persistence.)*

### 3. Run tests & start server
```bash
npm test
npm start
```
Open **`http://localhost:3000`** (or **`http://localhost:3000/play`** for the quick 2-tab practice board).
