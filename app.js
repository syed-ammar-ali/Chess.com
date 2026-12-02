require("dotenv").config();

const express = require("express");
const crypto = require("crypto");
const socket = require("socket.io");
const http = require("http");
const path = require("path");
const { adminAuth, db, FieldValue, hasServiceAccount } = require("./config/firebase-admin");
const requireAuth = require("./middleware/requireAuth");
const { initSocketHandlers } = require("./socket/roomManager");
const { askGeminiMagnusCoach } = require("./services/magnusCoach");
const { CHESS_SETUPS } = require("./services/chessSetups");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
const server = http.createServer(app);
const io = socket(server);

// Production security headers (preserving Google Sign-In popup/redirect + Web Workers)
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});

// Simple sliding-window per-IP rate limiter for AI endpoints
function createRateLimiter({ windowMs = 60_000, maxRequests = 30 } = {}) {
  const hits = new Map();
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length) hits.set(ip, fresh);
      else hits.delete(ip);
    }
  }, windowMs);
  cleanup.unref?.();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(ip) || []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      return res.status(429).json({ error: "Too many coach requests. Wait a few seconds." });
    }
    recent.push(now);
    hits.set(ip, recent);
    return next();
  };
}

const coachLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });
const vipLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 10 });

const firebaseConfig = {
  apiKey: process.env.FIREBASE_API_KEY,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN,
  projectId: process.env.FIREBASE_PROJECT_ID,
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.FIREBASE_APP_ID,
};

app.set("view engine", "ejs");
app.use(express.static(path.join(__dirname, "Public")));
app.use(express.json({ limit: "32kb" }));

// Pages
app.get("/", (req, res) => {
  res.render("landing", { firebaseConfig });
});

app.get("/lobby", (req, res) => {
  res.render("lobby", { firebaseConfig, hasServiceAccount, chessSetups: CHESS_SETUPS });
});

app.get("/play", (req, res) => {
  res.render("index", { firebaseConfig, chessSetups: CHESS_SETUPS });
});

app.get("/game/:roomId", (req, res) => {
  res.render("game", {
    firebaseConfig,
    roomId: req.params.roomId,
    chessSetups: CHESS_SETUPS,
  });
});

app.get("/review/:gameId", (req, res) => {
  res.render("review", {
    firebaseConfig,
    gameId: req.params.gameId,
  });
});

// Protected API endpoints
app.get("/api/me", requireAuth, (req, res) => {
  res.json({
    uid: req.user.uid,
    email: req.user.email,
    name: req.user.name || null,
    vip: req.user.vip === true,
    hasServiceAccount,
  });
});

app.post("/api/profile/init", requireAuth, async (req, res) => {
  if (!hasServiceAccount) {
    return res.status(503).json({ error: "Server Firestore credentials not configured." });
  }
  try {
    const userRef = db.collection("users").doc(req.user.uid);
    const snap = await userRef.get();
    const fallbackName = (req.user.name || req.user.email?.split("@")[0] || "Player").slice(0, 100);
    const email = req.user.email || "";
    const photoURL = req.user.picture || null;

    if (!snap.exists) {
      const initialDoc = {
        uid: req.user.uid,
        displayName: fallbackName,
        email,
        photoURL,
        createdAt: FieldValue.serverTimestamp(),
        stats: { wins: 0, losses: 0, draws: 0, gamesPlayed: 0, rating: 0 },
      };
      await userRef.set(initialDoc);
      return res.json({ displayName: fallbackName, isNewProfile: true });
    }

    const existing = snap.data() || {};
    const resolvedName =
      typeof existing.displayName === "string" && existing.displayName.trim()
        ? existing.displayName.trim()
        : fallbackName;

    if (existing.email !== email || existing.photoURL !== photoURL) {
      await userRef.set({ email, photoURL }, { merge: true });
    }
    return res.json({ displayName: resolvedName, isNewProfile: false });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Could not initialize profile." });
  }
});

app.post("/api/vip/verify", requireAuth, vipLimiter, async (req, res) => {
  if (!hasServiceAccount) {
    return res.status(503).json({ ok: false, error: "Server auth claims unavailable." });
  }
  const configured = (process.env.VIP_PASSPHRASE || "").trim().toLowerCase();
  if (!configured) {
    return res.status(503).json({ ok: false, error: "VIP phrase not configured on server." });
  }
  const candidate = typeof req.body?.phrase === "string" ? req.body.phrase.trim().toLowerCase() : "";
  if (!candidate || candidate.length > 120) {
    return res.status(400).json({ ok: false, error: "Enter a valid phrase." });
  }

  const hashA = crypto.createHash("sha256").update(candidate).digest();
  const hashB = crypto.createHash("sha256").update(configured).digest();
  if (!crypto.timingSafeEqual(hashA, hashB)) {
    return res.status(403).json({ ok: false, error: "That phrase didn't match." });
  }

  try {
    await adminAuth.setCustomUserClaims(req.user.uid, { vip: true });
    return res.json({ ok: true, vip: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: "Could not register VIP claim." });
  }
});

app.get("/api/game/:gameId", requireAuth, async (req, res) => {
  if (!hasServiceAccount) {
    return res.status(503).json({ error: "Server Firestore credentials not configured." });
  }
  try {
    const snap = await db.collection("games").doc(req.params.gameId).get();
    if (!snap.exists) return res.status(404).json({ error: "Game not found." });
    return res.json({ id: snap.id, ...snap.data() });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Health check for hosting platforms (Railway/Render)
app.get("/health", (req, res) => {
  res.json({ ok: true, firestore: hasServiceAccount });
});

// Magnus Coach LLM endpoint (uses Gemini Free Tier with automatic local fallback)
app.post("/api/coach", coachLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    if (typeof body.question === "string" && body.question.length > 400) {
      return res.status(400).json({ error: "Question too long." });
    }
    const result = await askGeminiMagnusCoach({
      fen: typeof body.fen === "string" ? body.fen.slice(0, 120) : "",
      yourMove: typeof body.yourMove === "string" ? body.yourMove.slice(0, 16) : null,
      bestMove: typeof body.bestMove === "string" ? body.bestMove.slice(0, 16) : null,
      magnusMove: typeof body.magnusMove === "string" ? body.magnusMove.slice(0, 16) : null,
      classification: typeof body.classification === "string" ? body.classification.slice(0, 20) : null,
      cpLoss: Number.isFinite(Number(body.cpLoss)) ? Number(body.cpLoss) : 0,
      evalText: typeof body.evalText === "string" ? body.evalText.slice(0, 32) : null,
      opening: typeof body.opening === "string" ? body.opening.slice(0, 120) : null,
      motifs: Array.isArray(body.motifs) ? body.motifs.slice(0, 5).map(String) : [],
      legalSample: Array.isArray(body.legalSample) ? body.legalSample.slice(0, 8).map(String) : [],
      question: typeof body.question === "string" ? body.question.trim() : null,
      language: typeof body.language === "string" ? body.language : "en",
      studentColor: body.studentColor === "Black" ? "Black" : "White",
    });
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: "Coach unavailable." });
  }
});

// Initialize room-based Socket.IO handlers
initSocketHandlers(io);

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Chess server running on http://localhost:${PORT}`);
  });

  const shutdown = (signal) => {
    console.log(`[${signal}] Shutting down gracefully...`);
    io.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

module.exports = { app, server, io };
