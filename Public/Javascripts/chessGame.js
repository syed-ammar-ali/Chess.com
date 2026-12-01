import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { animate, spring } from "https://cdn.jsdelivr.net/npm/animejs@4.5.0/dist/bundles/anime.esm.min.js";
import {
  pickMagnusBookMove,
  selectMagnusMove,
  uciToSan,
  gradeHumanMove,
  detectPositionMotifs,
} from "/Javascripts/magnusEngine.js";

// Initialize Chess engine (v1.4.0 matching server)
const chess = new Chess();

// DOM elements
const boardElement = document.querySelector(".chessboard");
const statusBanner = document.getElementById("status-banner");
const statusText = document.getElementById("status-text");
const statusIcon = document.getElementById("status-icon");
const openingBadge = document.getElementById("opening-badge");
const whiteStatus = document.getElementById("white-status");
const blackStatus = document.getElementById("black-status");
const opponentTurnIndicator = document.getElementById("opponent-turn-indicator");
const playerTurnIndicator = document.getElementById("player-turn-indicator");
const opponentBadge = document.getElementById("opponent-badge");
const playerBadge = document.getElementById("player-badge");
const opponentName = document.getElementById("opponent-name");
const playerName = document.getElementById("player-name");
const opponentAvatar = document.getElementById("opponent-avatar");
const playerAvatar = document.getElementById("player-avatar");
const opponentCaptured = document.getElementById("opponent-captured");
const playerCaptured = document.getElementById("player-captured");
const opponentTimerEl = document.getElementById("opponent-timer");
const playerTimerEl = document.getElementById("player-timer");
const moveHistoryBody = document.getElementById("move-history-body");
const moveHistoryContainer = document.getElementById("move-history-container");
const emptyHistory = document.getElementById("empty-history");
const moveCount = document.getElementById("move-count");
const btnFlip = document.getElementById("btn-flip");
const btnReset = document.getElementById("btn-reset");
const btnResign = document.getElementById("btn-resign");
const btnDraw = document.getElementById("btn-draw");
const btnCopyInvite = document.getElementById("btn-copy-invite");
const inviteBanner = document.getElementById("invite-banner");
const btnPracticeAI = document.getElementById("btn-practice-ai");
const practiceAILabel = document.getElementById("practice-ai-label");
const magnusCoachCard = document.getElementById("magnus-coach-card");
const quickTipsCard = document.getElementById("quick-tips-card");
const coachMessageEl = document.getElementById("coach-message");
const coachMoveBadge = document.getElementById("coach-move-badge");
const coachAccuracyBadge = document.getElementById("coach-accuracy-badge");
const btnCoachHint = document.getElementById("btn-coach-hint");
const btnCoachRetry = document.getElementById("btn-coach-retry");
const coachAskInput = document.getElementById("coach-ask-input");
const btnCoachAsk = document.getElementById("btn-coach-ask");
const chatCard = document.getElementById("chat-card");
const btnSoundToggle = document.getElementById("btn-sound-toggle");
const soundIcon = document.getElementById("sound-icon");
const promotionModal = document.getElementById("promotion-modal");
const promotionOptions = document.getElementById("promotion-options");
const toastContainer = document.getElementById("toast-container");
const checkFlashOverlay = document.getElementById("check-flash-overlay");
const boardThemeSelect = document.getElementById("board-theme-select");
const pieceSetSelect = document.getElementById("piece-set-select");
const animSpeedSelect = document.getElementById("anim-speed-select");
const chatMessages = document.getElementById("chat-messages");
const chatInput = document.getElementById("chat-input");
const chatSend = document.getElementById("chat-send");
const drawBanner = document.getElementById("draw-offer-banner");
const drawOfferText = document.getElementById("draw-offer-text");
const btnAcceptDraw = document.getElementById("btn-accept-draw");
const btnDeclineDraw = document.getElementById("btn-decline-draw");

// State
let socket = null;
let playerRole = null; // 'w', 'b', or null (spectator)
let isFlipped = false;
let selectedSquare = null;
let legalMoves = [];
let lastMove = null;
let soundEnabled = true;
let pendingPromotion = null;
let isBoardInitialized = false;
let pieceElements = [];
let latestMeta = null;
let localAIMode = false;
let onlineRoleBackup = null;

// Stockfish AI & Magnus Coach state
let stockfishWorker = null;
let stockfishReady = false;
let aiThinking = false;
let sfReadyPromise = null;
let sfSearchQueue = Promise.resolve();
let preHumanEval = null;
let preHumanEvalPromise = null;
let lastCoachState = null; // { fenBeforeHuman, bestUci, bestSan, evalText, motifs, classification, cpLoss }
let coachHighlightSquares = null; // { from, to }
let accuracySamples = [];
let lastRoomHumanTurn = null; // { fenBefore, san }

const VALID_PIECE_SETS = ["cburnett", "merida", "alpha", "maestro"];
const VALID_THEMES = ["classic", "walnut", "ice", "midnight"];
const ANIM_SPEEDS = { turbo: 95, snappy: 185, smooth: 280 };

let currentAnimSpeed = ANIM_SPEEDS[localStorage.getItem("animSpeed")]
  ? localStorage.getItem("animSpeed")
  : "snappy";

const applyAnimSpeed = (speed) => {
  if (!ANIM_SPEEDS[speed]) return;
  currentAnimSpeed = speed;
  localStorage.setItem("animSpeed", speed);
  if (animSpeedSelect) animSpeedSelect.value = speed;
};

let currentPieceSet = VALID_PIECE_SETS.includes(localStorage.getItem("pieceSet"))
  ? localStorage.getItem("pieceSet")
  : "cburnett";

let currentTheme = VALID_THEMES.includes(localStorage.getItem("boardTheme"))
  ? localStorage.getItem("boardTheme")
  : "classic";

const applyBoardTheme = (theme) => {
  if (!VALID_THEMES.includes(theme)) return;
  currentTheme = theme;
  localStorage.setItem("boardTheme", theme);
  document.body.classList.remove("theme-walnut", "theme-ice", "theme-midnight");
  if (theme !== "classic") {
    document.body.classList.add(`theme-${theme}`);
  }
  if (boardThemeSelect) boardThemeSelect.value = theme;
};

const getPieceSVG = (type, color, set = currentPieceSet) => {
  const c = color === "w" ? "w" : "b";
  const t = type.toUpperCase();
  return `https://lichess1.org/assets/piece/${set}/${c}${t}.svg`;
};

const applyPieceSet = (set) => {
  if (!VALID_PIECE_SETS.includes(set)) return;
  currentPieceSet = set;
  localStorage.setItem("pieceSet", set);
  if (pieceSetSelect) pieceSetSelect.value = set;

  pieceElements.forEach((el) => {
    el.style.backgroundImage = `url('${getPieceSVG(el.dataset.type, el.dataset.color)}')`;
  });
  updatePlayerCards();
  updateCapturedPieces();
  updateGameUI();
};

// Howler.js Sound Engine
const sounds = typeof Howl !== "undefined"
  ? {
      move: new Howl({ src: ["/sounds/move.mp3"], volume: 0.75 }),
      capture: new Howl({ src: ["/sounds/capture.mp3"], volume: 0.85 }),
      check: new Howl({ src: ["/sounds/check.mp3"], volume: 0.8 }),
      castle: new Howl({ src: ["/sounds/castle.mp3"], volume: 0.75 }),
      end: new Howl({ src: ["/sounds/game-end.mp3"], volume: 0.7 }),
      error: new Howl({ src: ["/sounds/error.mp3"], volume: 0.5 }),
    }
  : {};

const playSound = (name) => {
  if (!soundEnabled) return;
  sounds[name]?.play();
};

// Toast Notifications
function showToast(message, type = "info") {
  const bgColors = {
    info: "bg-zinc-800/95 border-zinc-700 text-zinc-100",
    success: "bg-emerald-950/90 border-emerald-600/50 text-emerald-100",
    warning: "bg-amber-950/90 border-amber-600/50 text-amber-100",
    error: "bg-rose-950/90 border-rose-600/50 text-rose-100",
  };
  const icons = { info: "ℹ️", success: "🎉", warning: "⚠️", error: "❌" };

  const toast = document.createElement("div");
  toast.className = `pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border shadow-xl text-xs font-medium opacity-0 ${bgColors[type] || bgColors.info}`;
  toast.innerHTML = `<span class="text-base">${icons[type] || icons.info}</span><span class="flex-1"></span>`;
  toast.querySelector("span.flex-1").textContent = message;

  toastContainer.appendChild(toast);

  animate(toast, {
    opacity: [0, 1],
    translateY: [14, 0],
    duration: 240,
    ease: "outCubic",
  });

  setTimeout(() => {
    animate(toast, {
      opacity: [1, 0],
      translateY: [0, 12],
      duration: 220,
      ease: "inCubic",
      onComplete: () => toast.remove(),
    });
  }, 4200);
}

// Stockfish Web Worker (Queue-based for MultiPV + Magnus Coach + Room AI)
function initStockfish(difficulty = 10) {
  if (stockfishWorker || typeof Worker === "undefined") return sfReadyPromise;

  stockfishWorker = new Worker("/Javascripts/vendor/stockfish.js");
  sfReadyPromise = new Promise((resolve) => {
    const onInitMsg = (e) => {
      const line = typeof e.data === "string" ? e.data : "";
      if (line === "readyok") {
        stockfishReady = true;
        stockfishWorker.removeEventListener("message", onInitMsg);
        resolve();
      }
    };
    stockfishWorker.addEventListener("message", onInitMsg);
  });

  stockfishWorker.postMessage("uci");
  stockfishWorker.postMessage(`setoption name Skill Level value ${Math.min(20, Math.max(0, difficulty))}`);
  stockfishWorker.postMessage("setoption name Contempt value 24");
  stockfishWorker.postMessage("isready");
  return sfReadyPromise;
}

function runStockfishSearch(fen, { depth = 10, multipv = 1 } = {}) {
  if (typeof Worker === "undefined") return Promise.resolve({ bestUci: null, candidates: [] });

  const task = sfSearchQueue.then(async () => {
    await initStockfish(latestMeta?.aiDifficulty || 14);
    if (!stockfishWorker) return { bestUci: null, candidates: [] };

    return new Promise((resolve) => {
      const pvMap = new Map();
      let settled = false;

      const finish = (bestUci) => {
        if (settled) return;
        settled = true;
        stockfishWorker.removeEventListener("message", onMsg);
        const candidates = Array.from(pvMap.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([, v]) => v);
        resolve({ bestUci, candidates });
      };

      const timeoutId = setTimeout(() => {
        stockfishWorker.postMessage("stop");
        finish(pvMap.get(1)?.uci || null);
      }, 9000);

      const onMsg = (e) => {
        const line = typeof e.data === "string" ? e.data : "";
        if (line.startsWith("info ") && line.includes(" score ") && line.includes(" pv ")) {
          const mpvMatch = line.match(/\bmultipv (\d+)/);
          const idx = mpvMatch ? parseInt(mpvMatch[1], 10) : 1;
          const cpMatch = line.match(/\bscore cp (-?\d+)/);
          const mateMatch = line.match(/\bscore mate (-?\d+)/);
          const pvMatch = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);
          if (pvMatch) {
            pvMap.set(idx, {
              uci: pvMatch[1],
              cp: cpMatch ? parseInt(cpMatch[1], 10) : undefined,
              mate: mateMatch ? parseInt(mateMatch[1], 10) : undefined,
            });
          }
        } else if (line.startsWith("bestmove")) {
          clearTimeout(timeoutId);
          const uci = line.split(" ")[1];
          finish(uci && uci !== "(none)" ? uci : pvMap.get(1)?.uci || null);
        }
      };

      stockfishWorker.addEventListener("message", onMsg);
      stockfishWorker.postMessage(`setoption name MultiPV value ${multipv}`);
      stockfishWorker.postMessage(`position fen ${fen}`);
      stockfishWorker.postMessage(`go depth ${depth}`);
    });
  });

  sfSearchQueue = task.catch(() => {});
  return task;
}

function schedulePreHumanEval() {
  if ((!localAIMode && !latestMeta?.isAI) || chess.turn() !== "w" || chess.isGameOver()) return;
  const fen = chess.fen();
  preHumanEvalPromise = runStockfishSearch(fen, { depth: 10, multipv: 1 }).then((res) => {
    const top = res.candidates[0];
    preHumanEval = {
      fen,
      bestUci: res.bestUci,
      bestSan: res.bestUci ? uciToSan(res.bestUci, fen) : null,
      cp: top?.cp ?? 0,
      mate: top?.mate,
    };
    return preHumanEval;
  });
}

function updateCoachBadgeUI(classification, cpLoss) {
  if (!coachMoveBadge || !coachAccuracyBadge) return;
  const styles = {
    Best: "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30",
    Good: "bg-sky-500/20 text-sky-300 border border-sky-500/30",
    Inaccuracy: "bg-amber-500/20 text-amber-300 border border-amber-500/30",
    Mistake: "bg-orange-500/20 text-orange-300 border border-orange-500/30",
    Blunder: "bg-rose-500/25 text-rose-300 border border-rose-500/40",
  };
  const symbols = { Best: "★ Best", Good: "✓ Good", Inaccuracy: "?! Inaccuracy", Mistake: "? Mistake", Blunder: "?? Blunder" };
  coachMoveBadge.textContent = symbols[classification] || classification;
  coachMoveBadge.className = `text-[10px] font-bold px-1.5 py-0.5 rounded ${styles[classification] || "bg-zinc-800 text-zinc-200"}`;
  coachMoveBadge.classList.remove("hidden");

  // Compute approximate accuracy score from average centipawn loss
  const moveAcc = Math.max(10, Math.min(100, Math.round(103 * Math.exp(-0.004 * (cpLoss || 0)))));
  accuracySamples.push(moveAcc);
  const avg = Math.round(accuracySamples.reduce((a, b) => a + b, 0) / accuracySamples.length);
  coachAccuracyBadge.textContent = `Acc: ${avg}%`;
}

async function fetchCoachComment(payload) {
  if (!coachMessageEl) return;
  coachMessageEl.textContent = "Master Ammar is reviewing your move...";
  try {
    const res = await fetch("/api/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data?.text) {
      coachMessageEl.textContent = data.text;
    }
  } catch {
    coachMessageEl.textContent = "Focus on piece activity and keeping your king safe.";
  }
}

async function handleMagnusAITurn(fenBeforeHuman, humanMoveResult) {
  if (!localAIMode || aiThinking) return;
  aiThinking = true;

  try {
    // 1. Ensure we have pre-move evaluation from before human played
    let pre = preHumanEval?.fen === fenBeforeHuman ? preHumanEval : null;
    if (!pre && preHumanEvalPromise) {
      const resolved = await preHumanEvalPromise;
      if (resolved?.fen === fenBeforeHuman) pre = resolved;
    }
    if (!pre) {
      const res = await runStockfishSearch(fenBeforeHuman, { depth: 10, multipv: 1 });
      const top = res.candidates[0];
      pre = {
        fen: fenBeforeHuman,
        bestUci: res.bestUci,
        bestSan: res.bestUci ? uciToSan(res.bestUci, fenBeforeHuman) : null,
        cp: top?.cp ?? 0,
        mate: top?.mate,
      };
    }

    const fenAfterHuman = chess.fen();
    const motifs = detectPositionMotifs(fenAfterHuman, humanMoveResult);

    if (chess.isGameOver()) {
      aiThinking = false;
      return;
    }

    // 2. Analyze human's move + get top 3 candidates for Master Ammar in one search
    const postSearch = await runStockfishSearch(fenAfterHuman, { depth: 12, multipv: 3 });
    const postTop = postSearch.candidates[0];
    const humanUci = humanMoveResult
      ? `${humanMoveResult.from}${humanMoveResult.to}${humanMoveResult.promotion || ""}`
      : null;
    const grade = gradeHumanMove(pre, postTop, humanUci);
    updateCoachBadgeUI(grade.classification, grade.cpLoss);

    // 3. Pick Magnus-style move (book first, else MultiPV 3 heuristic)
    const bookMove = pickMagnusBookMove(fenAfterHuman);
    const magnusMove = bookMove || selectMagnusMove(fenAfterHuman, postSearch.candidates);

    lastCoachState = {
      fenBeforeHuman,
      bestUci: pre.bestUci,
      bestSan: pre.bestSan,
      evalText: grade.evalText,
      motifs,
      classification: grade.classification,
      cpLoss: grade.cpLoss,
      yourMove: humanMoveResult?.san,
      magnusMove: magnusMove?.san || null,
    };

    if (magnusMove && localAIMode && chess.turn() === "b" && !chess.isGameOver()) {
      await new Promise((r) => setTimeout(r, 220));
      if (localAIMode && chess.turn() === "b") {
        applyMoveLocally(magnusMove, { emitGameOver: true });
      }
    }

    // 4. Ask Gemini Magnus Coach in background without blocking board input
    if (localAIMode) {
      fetchCoachComment({
        fen: fenAfterHuman,
        yourMove: humanMoveResult?.san,
        bestMove: pre.bestSan,
        magnusMove: magnusMove?.san || null,
        classification: grade.classification,
        cpLoss: grade.cpLoss,
        evalText: grade.evalText,
        motifs,
      });
      schedulePreHumanEval();
    }
  } finally {
    aiThinking = false;
  }
}

async function maybeTriggerAIMove() {
  if (localAIMode) return; // Handled by handleMagnusAITurn
  if (
    !latestMeta?.isAI ||
    latestMeta?.state !== "playing" ||
    chess.turn() !== "b" ||
    chess.isGameOver() ||
    aiThinking
  ) {
    return;
  }
  aiThinking = true;
  try {
    const fen = chess.fen();
    const depth = Math.min(18, Math.max(4, latestMeta.aiDifficulty || 12));
    const postSearch = await runStockfishSearch(fen, { depth, multipv: 3 });

    // Grade student's move & deliver coaching in room AI matches too
    if (lastRoomHumanTurn && magnusCoachCard) {
      let pre = preHumanEval?.fen === lastRoomHumanTurn.fenBefore ? preHumanEval : null;
      if (!pre && preHumanEvalPromise) {
        const resolved = await preHumanEvalPromise;
        if (resolved?.fen === lastRoomHumanTurn.fenBefore) pre = resolved;
      }
      if (pre) {
        const grade = gradeHumanMove(pre, postSearch.candidates[0], lastRoomHumanTurn.uci);
        updateCoachBadgeUI(grade.classification, grade.cpLoss);
        const motifs = detectPositionMotifs(fen, lastRoomHumanTurn.result);
        const bookMove = pickMagnusBookMove(fen);
        const chosen = bookMove || selectMagnusMove(fen, postSearch.candidates);
        lastCoachState = {
          fenBeforeHuman: lastRoomHumanTurn.fenBefore,
          bestUci: pre.bestUci,
          bestSan: pre.bestSan,
          evalText: grade.evalText,
          motifs,
          classification: grade.classification,
          cpLoss: grade.cpLoss,
        };
        if (chosen && latestMeta?.state === "playing" && chess.turn() === "b") {
          setTimeout(() => {
            if (latestMeta?.state === "playing" && chess.turn() === "b") {
              socket?.emit("aiMove", chosen);
            }
          }, 240);
        }
        fetchCoachComment({
          fen,
          yourMove: lastRoomHumanTurn.result?.san,
          bestMove: pre.bestSan,
          magnusMove: chosen?.san || null,
          classification: grade.classification,
          cpLoss: grade.cpLoss,
          evalText: grade.evalText,
          motifs,
        });
        lastRoomHumanTurn = null;
        return;
      }
    }

    const bookMove = pickMagnusBookMove(fen);
    const chosen = bookMove || selectMagnusMove(fen, postSearch.candidates);
    if (chosen && latestMeta?.state === "playing" && chess.turn() === "b") {
      setTimeout(() => {
        if (latestMeta?.state === "playing" && chess.turn() === "b") {
          socket?.emit("aiMove", chosen);
        }
      }, 240);
    }
  } finally {
    aiThinking = false;
  }
}

// Impact Ring on destination square
function spawnTileImpact(squareNotation, isCapture = false) {
  const sq = boardElement.querySelector(`[data-square="${squareNotation}"]`);
  if (!sq) return;

  const ring = document.createElement("div");
  ring.className = isCapture ? "tile-impact-ring capture" : "tile-impact-ring";
  sq.appendChild(ring);
  setTimeout(() => ring.remove(), 360);
}

// Capture Strike Particles & Micro-shake
function spawnCaptureStrike(squareNotation) {
  const sq = boardElement.querySelector(`[data-square="${squareNotation}"]`);
  if (!sq) return;

  boardElement.classList.remove("shake-hit");
  void boardElement.offsetWidth;
  boardElement.classList.add("shake-hit");
  setTimeout(() => boardElement.classList.remove("shake-hit"), 180);

  const rect = sq.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const colors = ["#f59e0b", "#ef4444", "#f97316", "#fbbf24", "#ffffff"];
  const count = 10;

  for (let i = 0; i < count; i++) {
    const p = document.createElement("div");
    const size = 4 + Math.random() * 6;
    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
    const dist = 24 + Math.random() * 44;
    const color = colors[i % colors.length];

    p.style.cssText = `
      position: fixed;
      width: ${size}px;
      height: ${size}px;
      border-radius: ${Math.random() > 0.45 ? "50%" : "2px"};
      background: ${color};
      left: ${cx - size / 2}px;
      top: ${cy - size / 2}px;
      pointer-events: none;
      z-index: 999;
      box-shadow: 0 0 8px ${color};
    `;
    document.body.appendChild(p);

    animate(p, {
      translateX: Math.cos(angle) * dist,
      translateY: Math.sin(angle) * dist,
      scale: [1.1, 0],
      opacity: [1, 0],
      duration: 300 + Math.random() * 140,
      ease: "outExpo",
      onComplete: () => p.remove(),
    });
  }
}

// Check Warning Flash & King Jolt
function triggerCheckAnimation() {
  if (checkFlashOverlay) {
    animate(checkFlashOverlay, {
      opacity: [0.85, 0],
      duration: 550,
      ease: "outQuad",
    });
  }

  const kingEl = pieceElements.find(
    (e) => e.dataset.type === "k" && e.dataset.color === chess.turn()
  );
  if (kingEl) {
    kingEl.classList.remove("king-in-check");
    void kingEl.offsetWidth;
    kingEl.classList.add("king-in-check");
    setTimeout(() => kingEl.classList.remove("king-in-check"), 540);
  }
}

// Game Over / Checkmate Celebration Overlay
function showGameOverOverlay({
  title,
  subtitle,
  isCheckmate = false,
  eloChange = null,
  opening = null,
  gameId = null,
}) {
  document.getElementById("checkmate-overlay")?.remove();

  const isRoomGame = !!window.roomId;
  let eloHtml = "";
  if (eloChange && (eloChange.white !== 0 || eloChange.black !== 0)) {
    const myDelta = playerRole === "b" ? eloChange.black : eloChange.white;
    const sign = myDelta >= 0 ? "+" : "";
    const deltaColor = myDelta >= 0 ? "text-emerald-400" : "text-rose-400";
    eloHtml = `<div class="text-xs font-bold ${deltaColor} mb-2">Rating change: ${sign}${myDelta} ELO</div>`;
  }

  const openingHtml = opening
    ? `<div class="text-xs text-zinc-400 mb-4">${opening}</div>`
    : `<div class="mb-4"></div>`;

  const reviewBtnHtml = gameId
    ? `<a href="/review/${gameId}" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition">🔍 Review</a>`
    : "";

  const lobbyBtnHtml = isRoomGame
    ? `<a href="/lobby" class="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold text-sm border border-zinc-700 transition">🏠 Lobby</a>`
    : "";

  const overlay = document.createElement("div");
  overlay.id = "checkmate-overlay";
  overlay.innerHTML = `
    <div class="checkmate-card">
      <div class="text-5xl mb-3">${isCheckmate ? "♛" : "🤝"}</div>
      <h2 class="text-2xl font-extrabold text-white tracking-tight mb-1"></h2>
      <p class="text-sm text-zinc-300 mb-2"></p>
      ${eloHtml}
      ${openingHtml}
      <div class="flex items-center justify-center gap-2.5 flex-wrap">
        <button id="overlay-new-game"
          class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm transition shadow-lg shadow-emerald-950/60 cursor-pointer">
          ${isRoomGame ? "🔄 Rematch" : "⚡ Play Again"}
        </button>
        ${reviewBtnHtml}
        ${lobbyBtnHtml}
        <button id="overlay-inspect"
          class="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold text-sm border border-zinc-700 transition cursor-pointer">
          Inspect
        </button>
      </div>
    </div>
  `;
  overlay.querySelector("h2").textContent = title;
  overlay.querySelector("p").textContent = subtitle;
  document.body.appendChild(overlay);

  overlay.querySelector("#overlay-new-game").addEventListener("click", () => {
    if (localAIMode) {
      startLocalAIMatch();
      document.getElementById("checkmate-overlay")?.remove();
    } else if (isRoomGame) {
      socket?.emit("requestRematch");
    } else {
      socket?.emit("resetGame");
    }
  });
  overlay.querySelector("#overlay-inspect").addEventListener("click", () => {
    animate(overlay, {
      opacity: [1, 0],
      duration: 200,
      ease: "inQuad",
      onComplete: () => overlay.remove(),
    });
  });

  animate(overlay, {
    opacity: [0, 1],
    duration: 280,
    ease: "outQuad",
  });
  animate(overlay.querySelector(".checkmate-card"), {
    scale: [0.8, 1],
    duration: 420,
    ease: spring({ bounce: 0.38, duration: 420 }),
  });

  if (isCheckmate && typeof confetti !== "undefined") {
    const colors = ["#10b981", "#f59e0b", "#3b82f6", "#8b5cf6", "#ef4444"];
    confetti({ particleCount: 95, spread: 72, origin: { y: 0.6 }, colors });
    setTimeout(() => confetti({ particleCount: 60, spread: 100, origin: { y: 0.45 }, colors }), 240);
    setTimeout(() => confetti({ particleCount: 75, spread: 85, origin: { y: 0.55 }, colors }), 480);
  }
}

// Initialize static board squares
const initBoard = () => {
  boardElement.innerHTML = "";
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const isLight = (r + c) % 2 === 0;

      const squareElement = document.createElement("div");
      squareElement.classList.add("square", isLight ? "light" : "dark");
      squareElement.dataset.index = `${r}-${c}`;

      squareElement.addEventListener("dragover", (e) => e.preventDefault());
      squareElement.addEventListener("drop", (e) => {
        e.preventDefault();
        const fromSquare = e.dataTransfer.getData("text/plain");
        if (fromSquare && squareElement.dataset.square) {
          attemptMove(fromSquare, squareElement.dataset.square);
        }
      });

      squareElement.addEventListener("click", (e) => {
        if (e.target === squareElement || e.target.classList.contains("move-hint")) {
          if (squareElement.dataset.square) {
            handleSquareClick(squareElement.dataset.square);
          }
        }
      });

      boardElement.appendChild(squareElement);
    }
  }
};

const updateBoardSquares = () => {
  const squares = boardElement.querySelectorAll(".square");
  squares.forEach((sq, idx) => {
    const r = Math.floor(idx / 8);
    const c = idx % 8;

    const fileChar = isFlipped ? String.fromCharCode(104 - c) : String.fromCharCode(97 + c);
    const rankNum = isFlipped ? 1 + r : 8 - r;
    const squareNotation = `${fileChar}${rankNum}`;

    sq.dataset.square = squareNotation;

    let rankLabel = sq.querySelector(".coord-rank");
    if (c === 0) {
      if (!rankLabel) {
        rankLabel = document.createElement("span");
        rankLabel.className = "coord-rank";
        sq.appendChild(rankLabel);
      }
      rankLabel.textContent = `${rankNum}`;
    } else if (rankLabel) {
      rankLabel.remove();
    }

    let fileLabel = sq.querySelector(".coord-file");
    if (r === 7) {
      if (!fileLabel) {
        fileLabel = document.createElement("span");
        fileLabel.className = "coord-file";
        sq.appendChild(fileLabel);
      }
      fileLabel.textContent = fileChar;
    } else if (fileLabel) {
      fileLabel.remove();
    }
  });
};

const renderBoard = (moveResult = null) => {
  if (!isBoardInitialized) {
    initBoard();
    isBoardInitialized = true;
  }

  updateBoardSquares();

  const board = chess.board();

  let checkKingSquare = null;
  if (chess.isCheck()) {
    const checkedTurn = chess.turn();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.type === "k" && p.color === checkedTurn) {
          checkKingSquare = `${String.fromCharCode(97 + c)}${8 - r}`;
        }
      }
    }
  }

  const squares = boardElement.querySelectorAll(".square");
  squares.forEach((sq) => {
    const squareNotation = sq.dataset.square;
    sq.classList.remove("last-move", "selected", "in-check", "best-move-from", "best-move-to");

    if (lastMove && (lastMove.from === squareNotation || lastMove.to === squareNotation)) {
      sq.classList.add("last-move");
    }
    if (coachHighlightSquares?.from === squareNotation) {
      sq.classList.add("best-move-from");
    }
    if (coachHighlightSquares?.to === squareNotation) {
      sq.classList.add("best-move-to");
    }
    if (selectedSquare === squareNotation) {
      sq.classList.add("selected");
    }
    if (checkKingSquare === squareNotation) {
      sq.classList.add("in-check");
    }

    sq.querySelector(".move-hint")?.remove();

    const legalMove = legalMoves.find((m) => m.to === squareNotation);
    if (legalMove) {
      const isCapture = !!legalMove.captured || !!chess.get(squareNotation);
      const hintIndicator = document.createElement("div");
      hintIndicator.className = isCapture ? "capture-indicator move-hint" : "move-indicator move-hint";
      sq.appendChild(hintIndicator);
    }
  });

  const newPieces = [];
  board.forEach((row, rowIndex) => {
    row.forEach((piece, colIndex) => {
      if (piece) {
        newPieces.push({
          ...piece,
          square: `${String.fromCharCode(97 + colIndex)}${8 - rowIndex}`,
        });
      }
    });
  });

  const matchedDoms = new Set();

  // Pass 1: exact matches
  newPieces.forEach((np) => {
    const match = pieceElements.find(
      (dom) =>
        !matchedDoms.has(dom) &&
        dom.dataset.square === np.square &&
        dom.dataset.type === np.type &&
        dom.dataset.color === np.color
    );
    if (match) {
      np.element = match;
      matchedDoms.add(match);
    }
  });

  // Pass 1.5: direct moved piece
  if (moveResult) {
    const directTarget = newPieces.find((np) => !np.element && np.square === moveResult.to);
    if (directTarget) {
      const fromDom = pieceElements.find(
        (dom) =>
          !matchedDoms.has(dom) &&
          dom.dataset.square === moveResult.from &&
          dom.dataset.color === directTarget.color
      );
      if (fromDom) {
        directTarget.element = fromDom;
        matchedDoms.add(fromDom);
        fromDom.dataset.square = directTarget.square;
        if (fromDom.dataset.type !== directTarget.type) {
          fromDom.dataset.type = directTarget.type;
          fromDom.style.backgroundImage = `url('${getPieceSVG(directTarget.type, directTarget.color)}')`;
          fromDom.classList.add("promoting");
          setTimeout(() => fromDom.classList.remove("promoting"), 440);
        }
      }
    }
  }

  // Pass 2: moved pieces
  newPieces.forEach((np) => {
    if (!np.element) {
      const match = pieceElements.find(
        (dom) =>
          !matchedDoms.has(dom) &&
          dom.dataset.type === np.type &&
          dom.dataset.color === np.color
      );
      if (match) {
        np.element = match;
        matchedDoms.add(match);
        np.element.dataset.square = np.square;
      }
    }
  });

  // Pass 3: promotions
  newPieces.forEach((np) => {
    if (!np.element) {
      const match = pieceElements.find(
        (dom) =>
          !matchedDoms.has(dom) &&
          dom.dataset.type === "p" &&
          dom.dataset.color === np.color
      );
      if (match) {
        np.element = match;
        matchedDoms.add(match);
        np.element.dataset.square = np.square;
        np.element.dataset.type = np.type;
        np.element.style.backgroundImage = `url('${getPieceSVG(np.type, np.color)}')`;
        np.element.classList.add("promoting");
        setTimeout(() => np.element.classList.remove("promoting"), 440);
      }
    }
  });

  if (moveResult?.captured) {
    const capturedSquare = moveResult.flags?.includes("e")
      ? `${moveResult.to[0]}${moveResult.from[1]}`
      : moveResult.to;
    spawnCaptureStrike(capturedSquare);
  }
  if (moveResult?.to) {
    spawnTileImpact(moveResult.to, !!moveResult.captured);
  }

  pieceElements.forEach((dom) => {
    if (!matchedDoms.has(dom)) {
      dom.style.zIndex = "35";
      animate(dom, {
        scale: [1, 1.32, 0],
        rotate: (Math.random() - 0.5) * 50,
        opacity: [1, 1, 0],
        duration: 210,
        ease: "inExpo",
        onComplete: () => dom.remove(),
      });
    }
  });

  const isCastle = !!(moveResult?.flags?.includes("k") || moveResult?.flags?.includes("q"));

  pieceElements = [];

  newPieces.forEach((np) => {
    const fileCode = np.square.charCodeAt(0);
    const rankNum = parseInt(np.square[1], 10);
    const c = isFlipped ? 104 - fileCode : fileCode - 97;
    const r = isFlipped ? rankNum - 1 : 8 - rankNum;
    const targetLeft = `${c * 12.5}%`;
    const targetTop = `${r * 12.5}%`;

    if (!np.element) {
      const el = document.createElement("div");
      el.classList.add("piece", np.color === "w" ? "white" : "black");
      el.dataset.square = np.square;
      el.dataset.type = np.type;
      el.dataset.color = np.color;
      el.style.left = targetLeft;
      el.style.top = targetTop;
      el.style.backgroundImage = `url('${getPieceSVG(np.type, np.color)}')`;
      el.style.opacity = "0";
      boardElement.appendChild(el);

      animate(el, {
        opacity: [0, 1],
        scale: [0.6, 1],
        duration: 180,
        ease: "outBack",
      });

      el.addEventListener("dragstart", (e) => {
        const canMove = playerRole === el.dataset.color && chess.turn() === playerRole;
        if (!canMove) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.setData("text/plain", el.dataset.square);
        requestAnimationFrame(() => el.classList.add("dragging"));
        selectSquare(el.dataset.square);
      });

      el.addEventListener("dragend", () => {
        el.classList.remove("dragging");
      });

      el.addEventListener("dragover", (e) => e.preventDefault());
      el.addEventListener("drop", (e) => {
        e.preventDefault();
        const fromSquare = e.dataTransfer.getData("text/plain");
        if (fromSquare && el.dataset.square && fromSquare !== el.dataset.square) {
          attemptMove(fromSquare, el.dataset.square);
        }
      });

      el.addEventListener("click", () => {
        handleSquareClick(el.dataset.square);
      });

      np.element = el;
    } else {
      const el = np.element;
      const isMoving = el.style.left !== targetLeft || el.style.top !== targetTop;

      if (isMoving) {
        el.style.zIndex = "50";
        const isCaptureLanding = !!(moveResult?.captured && np.square === moveResult.to);
        const castleDelay = isCastle && np.type === "r" ? 75 : 0;

        const moveMs = ANIM_SPEEDS[currentAnimSpeed] || 185;
        animate(el, {
          left: targetLeft,
          top: targetTop,
          scale: isCaptureLanding ? [1, 1.22, 1] : [1, 1.07, 1],
          duration: moveMs,
          delay: castleDelay,
          ease: spring({ bounce: 0.25, duration: moveMs }),
          onComplete: () => {
            el.style.zIndex = "20";
          },
        });
      }
    }

    const canMove = playerRole === np.color && chess.turn() === playerRole;
    np.element.classList.toggle("draggable", canMove);
    np.element.draggable = canMove;
    np.element.style.opacity = "1";

    pieceElements.push(np.element);
  });

  updateCapturedPieces();
};

const handleSquareClick = (squareNotation) => {
  if (!playerRole || chess.turn() !== playerRole) {
    if (playerRole && chess.turn() !== playerRole) {
      showToast("Wait for your turn!", "warning");
      playSound("error");
    }
    return;
  }

  if (selectedSquare) {
    const isTarget = legalMoves.some((m) => m.to === squareNotation);
    if (isTarget) {
      attemptMove(selectedSquare, squareNotation);
      return;
    }
  }

  const piece = chess.get(squareNotation);
  if (piece && piece.color === playerRole) {
    selectSquare(squareNotation);
  } else {
    clearSelection();
    renderBoard();
  }
};

const selectSquare = (squareNotation) => {
  selectedSquare = squareNotation;
  legalMoves = chess.moves({ square: squareNotation, verbose: true });
  renderBoard();
};

const clearSelection = () => {
  selectedSquare = null;
  legalMoves = [];
};

const attemptMove = (from, to) => {
  if (!playerRole || chess.turn() !== playerRole) return;

  const piece = chess.get(from);
  if (!piece) return;

  const isLegal = chess.moves({ square: from, verbose: true }).some((m) => m.to === to);
  if (!isLegal) {
    showToast("Illegal move!", "error");
    playSound("error");
    return;
  }

  const targetRank = parseInt(to[1], 10);
  const isPawnPromotion =
    piece.type === "p" &&
    ((piece.color === "w" && targetRank === 8) || (piece.color === "b" && targetRank === 1));

  if (isPawnPromotion) {
    pendingPromotion = { from, to };
    showPromotionModal(piece.color);
    return;
  }

  sendMove({ from, to });
};

const cancelPromotionModal = () => {
  if (!pendingPromotion) return;
  pendingPromotion = null;
  promotionModal.classList.add("hidden");
  clearSelection();
  renderBoard();
};

promotionModal?.addEventListener("click", (e) => {
  if (e.target === promotionModal) cancelPromotionModal();
});

const showPromotionModal = (color) => {
  promotionOptions.innerHTML = "";
  [
    { type: "q", label: "Queen" },
    { type: "r", label: "Rook" },
    { type: "b", label: "Bishop" },
    { type: "n", label: "Knight" },
  ].forEach((p) => {
    const btn = document.createElement("button");
    btn.className =
      "p-3 rounded-lg bg-zinc-800 hover:bg-emerald-600/30 border border-zinc-700 hover:border-emerald-500 transition flex flex-col items-center gap-1 group";
    btn.innerHTML = `
      <img src="${getPieceSVG(p.type, color)}" alt="${p.label}" class="w-11 h-11 drop-shadow group-hover:scale-110 transition-transform" />
      <span class="text-[10px] text-zinc-400 font-semibold uppercase tracking-wider">${p.label}</span>
    `;
    btn.addEventListener("click", () => {
      promotionModal.classList.add("hidden");
      if (pendingPromotion) {
        sendMove({ ...pendingPromotion, promotion: p.type });
        pendingPromotion = null;
      }
    });
    promotionOptions.appendChild(btn);
  });

  promotionModal.classList.remove("hidden");
};

const sendMove = (move) => {
  clearSelection();
  coachHighlightSquares = null;
  if (localAIMode) {
    const fenBeforeHuman = chess.fen();
    const res = applyMoveLocally(move, { emitGameOver: true });
    if (res && !chess.isGameOver()) {
      handleMagnusAITurn(fenBeforeHuman, res);
    }
    return;
  }
  if (latestMeta?.isAI && chess.turn() === "w") {
    const fenBefore = chess.fen();
    let preview = null;
    try {
      preview = new Chess(fenBefore).move(move);
    } catch {
      preview = null;
    }
    if (preview) {
      lastRoomHumanTurn = {
        fenBefore,
        result: preview,
        uci: `${preview.from}${preview.to}${preview.promotion || ""}`,
      };
    }
  }
  socket?.emit("move", move);
};

function applyMoveLocally(move, { emitGameOver = false } = {}) {
  let result = null;
  try {
    result = chess.move(move);
  } catch {
    return null;
  }

  lastMove = move;
  drawBanner?.classList.add("hidden");

  if (result) {
    if (result.flags?.includes("k") || result.flags?.includes("q")) {
      playSound("castle");
    } else if (result.captured) {
      playSound("capture");
    } else {
      playSound("move");
    }
  }

  recordMoveHistory(move);
  renderBoard(result);
  updateGameUI();

  if (chess.isCheck() && !chess.isCheckmate()) {
    playSound("check");
    triggerCheckAnimation();
  }

  if (emitGameOver && chess.isGameOver()) {
    playSound("end");
    if (chess.isCheckmate()) {
      const winner = chess.turn() === "w" ? "Master Ammar" : "You";
      showGameOverOverlay({
        title: `${winner} ${winner === "You" ? "Win!" : "Wins!"}`,
        subtitle: `Checkmate! ${winner} won the match.`,
        isCheckmate: true,
      });
    } else {
      showGameOverOverlay({
        title: "Game Drawn",
        subtitle: chess.isStalemate() ? "Draw by stalemate!" : "Game drawn.",
        isCheckmate: false,
      });
    }
    return result;
  }

  maybeTriggerAIMove();
  return result;
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

const updateCapturedPieces = () => {
  const fullSet = {
    w: { p: 8, r: 2, n: 2, b: 2, q: 1 },
    b: { p: 8, r: 2, n: 2, b: 2, q: 1 },
  };

  const currentBoard = chess.board();
  const remaining = {
    w: { p: 0, r: 0, n: 0, b: 0, q: 0 },
    b: { p: 0, r: 0, n: 0, b: 0, q: 0 },
  };

  let whiteMaterial = 0;
  let blackMaterial = 0;

  currentBoard.forEach((row) => {
    row.forEach((sq) => {
      if (sq && sq.type !== "k") {
        remaining[sq.color][sq.type]++;
        const val = PIECE_VALUES[sq.type] || 0;
        if (sq.color === "w") whiteMaterial += val;
        else blackMaterial += val;
      }
    });
  });

  const capturedByWhite = [];
  const capturedByBlack = [];

  ["p", "n", "b", "r", "q"].forEach((t) => {
    const lostBlack = fullSet.b[t] - remaining.b[t];
    for (let i = 0; i < lostBlack; i++) capturedByWhite.push(getPieceSVG(t, "b"));
    const lostWhite = fullSet.w[t] - remaining.w[t];
    for (let i = 0; i < lostWhite; i++) capturedByBlack.push(getPieceSVG(t, "w"));
  });

  const diff = whiteMaterial - blackMaterial;
  const whiteAdv = diff > 0 ? `<span class="ml-1 text-[10px] font-bold px-1.5 py-0.2 rounded bg-zinc-800 text-emerald-400">+${diff}</span>` : "";
  const blackAdv = diff < 0 ? `<span class="ml-1 text-[10px] font-bold px-1.5 py-0.2 rounded bg-zinc-800 text-emerald-400">+${Math.abs(diff)}</span>` : "";

  const toImgHtml = (urls, advBadge) =>
    urls.map((u) => `<img src="${u}" class="w-4 h-4 inline-block drop-shadow-sm" alt="" />`).join("") + advBadge;

  if (isFlipped) {
    playerCaptured.innerHTML = toImgHtml(capturedByBlack, blackAdv);
    opponentCaptured.innerHTML = toImgHtml(capturedByWhite, whiteAdv);
  } else {
    playerCaptured.innerHTML = toImgHtml(capturedByWhite, whiteAdv);
    opponentCaptured.innerHTML = toImgHtml(capturedByBlack, blackAdv);
  }
};

const updatePlayerCards = () => {
  const bottomColor = isFlipped ? "b" : "w";
  const topColor = isFlipped ? "w" : "b";

  const renderAvatar = (avatarEl, color, playerData) => {
    if (playerData?.photoURL) {
      avatarEl.innerHTML = `<img src="${playerData.photoURL}" class="w-full h-full rounded-lg object-cover" alt="" />`;
    } else {
      avatarEl.innerHTML = `<img src="${getPieceSVG("p", color)}" class="w-5 h-5" alt="" />`;
    }
  };

  const bottomData = bottomColor === "w" ? latestMeta?.white : latestMeta?.black;
  const topData = topColor === "w" ? latestMeta?.white : latestMeta?.black;

  const formatCardName = (color, data) => {
    const colorName = color === "w" ? "White" : "Black";
    if (data?.displayName && data.displayName !== "Guest") {
      const ratingTag = data.rating ? ` (${data.rating})` : "";
      const youTag = playerRole === color ? " · You" : "";
      return `${data.displayName}${ratingTag}${youTag}`;
    }
    if (playerRole === color) return `You (${colorName})`;
    if (playerRole) return `Opponent (${colorName})`;
    return `${colorName} Player`;
  };

  playerName.textContent = formatCardName(bottomColor, bottomData);
  opponentName.textContent = formatCardName(topColor, topData);

  playerBadge.textContent = bottomColor === "w" ? "White" : "Black";
  playerBadge.className =
    playerRole === bottomColor
      ? "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-400"
      : "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-zinc-800 text-zinc-400";

  opponentBadge.textContent = topColor === "w" ? "White" : "Black";
  opponentBadge.className =
    playerRole === topColor
      ? "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-400"
      : "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-zinc-800 text-zinc-400";

  renderAvatar(playerAvatar, bottomColor, bottomData);
  renderAvatar(opponentAvatar, topColor, topData);

  const currentTurn = chess.turn();
  if (currentTurn === bottomColor) {
    playerTurnIndicator.classList.remove("hidden");
    opponentTurnIndicator.classList.add("hidden");
    playerTurnIndicator.innerHTML =
      playerRole === bottomColor
        ? '<span class="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span> Your Turn'
        : '<span class="w-2 h-2 rounded-full bg-emerald-400"></span> To Move';
  } else {
    playerTurnIndicator.classList.add("hidden");
    opponentTurnIndicator.classList.remove("hidden");
    opponentTurnIndicator.innerHTML =
      playerRole === topColor
        ? '<span class="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span> Your Turn'
        : latestMeta?.isAI
          ? "Master Ammar thinking..."
          : "Thinking...";
  }
};

const recordMoveHistory = (moveObj) => {
  const history = chess.history();
  const lastMoveSan = history[history.length - 1] || `${moveObj.from}-${moveObj.to}`;

  emptyHistory.style.display = "none";

  const moveNum = Math.ceil(history.length / 2);
  const isWhiteMove = history.length % 2 !== 0;

  if (isWhiteMove) {
    const tr = document.createElement("tr");
    tr.id = `move-row-${moveNum}`;
    tr.className = "hover:bg-zinc-800/40 text-zinc-300";
    tr.innerHTML = `
      <td class="font-bold text-zinc-500 py-1 sm:py-1.5">${moveNum}.</td>
      <td class="font-semibold text-zinc-100 py-1 sm:py-1.5">${lastMoveSan}</td>
      <td class="text-zinc-500 py-1 sm:py-1.5" id="move-black-${moveNum}">...</td>
    `;
    moveHistoryBody.appendChild(tr);
  } else {
    const blackCell = document.getElementById(`move-black-${moveNum}`);
    if (blackCell) {
      blackCell.textContent = lastMoveSan;
      blackCell.className = "font-semibold text-zinc-100 py-1 sm:py-1.5";
    }
  }

  moveCount.textContent = `${history.length} ${history.length === 1 ? "move" : "moves"}`;
  moveHistoryContainer.scrollTop = moveHistoryContainer.scrollHeight;
};

const resetMoveHistory = () => {
  moveHistoryBody.innerHTML = "";
  emptyHistory.style.display = "block";
  moveCount.textContent = "0 moves";
};

function syncMovesFromServer(meta) {
  if (!Array.isArray(meta?.moves)) return;
  const localHistory = chess.history();
  const inSync =
    localHistory.length === meta.moves.length &&
    localHistory.every((m, idx) => m === meta.moves[idx]);
  if (inSync && chess.fen() === meta.fen) return;

  chess.reset();
  resetMoveHistory();
  for (const san of meta.moves) {
    try {
      const moved = chess.move(san);
      if (moved) recordMoveHistory(moved);
    } catch {
      break;
    }
  }
  if (meta.fen && chess.fen() !== meta.fen) {
    chess.load(meta.fen);
  }
  lastMove = meta.lastMove || null;
  renderBoard();
}

const formatClock = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60).toString().padStart(2, "0");
  const rem = (s % 60).toString().padStart(2, "0");
  return `${m}:${rem}`;
};

const updateTimerDisplay = (whiteSec, blackSec) => {
  if (!playerTimerEl || !opponentTimerEl) return;
  if (!latestMeta || latestMeta.timeControlSeconds <= 0) {
    playerTimerEl.classList.add("hidden");
    opponentTimerEl.classList.add("hidden");
    return;
  }

  playerTimerEl.classList.remove("hidden");
  opponentTimerEl.classList.remove("hidden");

  const bottomColor = isFlipped ? "b" : "w";
  const myTime = bottomColor === "b" ? blackSec : whiteSec;
  const oppTime = bottomColor === "b" ? whiteSec : blackSec;
  const turn = chess.turn();
  const isPlaying = latestMeta?.state === "playing";

  playerTimerEl.textContent = formatClock(myTime);
  opponentTimerEl.textContent = formatClock(oppTime);

  playerTimerEl.classList.toggle("active", isPlaying && turn === bottomColor);
  opponentTimerEl.classList.toggle("active", isPlaying && turn !== bottomColor);

  playerTimerEl.classList.toggle("warning", myTime <= 30 && myTime > 10);
  playerTimerEl.classList.toggle("danger", myTime <= 10);
  opponentTimerEl.classList.toggle("warning", oppTime <= 30 && oppTime > 10);
  opponentTimerEl.classList.toggle("danger", oppTime <= 10);
};

const updateGameUI = (meta) => {
  if (meta) {
    latestMeta = meta;
    syncMovesFromServer(meta);
  }

  const currentTurn = chess.turn();
  const turnName = currentTurn === "w" ? "White" : "Black";
  statusIcon.innerHTML = `<img src="${getPieceSVG("p", currentTurn)}" class="w-5 h-5" alt="" />`;

  if (chess.isCheckmate()) {
    const winner = currentTurn === "w" ? "Black" : "White";
    statusBanner.className =
      "p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs sm:text-sm font-bold flex items-center gap-2.5 text-emerald-300";
    statusText.textContent = `Checkmate! ${winner} wins!`;
  } else if (chess.isCheck()) {
    statusBanner.className =
      "p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs sm:text-sm font-semibold flex items-center gap-2.5 text-rose-300";
    statusText.textContent = `Check! ${turnName} is under attack.`;
  } else if (latestMeta?.state === "waiting" && window.roomId) {
    statusBanner.className =
      "p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/30 text-xs sm:text-sm font-medium flex items-center gap-2.5 text-amber-200";
    statusText.textContent = "Waiting for opponent to join...";
  } else {
    statusBanner.className =
      "p-2.5 rounded-lg bg-zinc-800/60 border border-zinc-700/40 text-xs sm:text-sm font-medium flex items-center gap-2.5 text-zinc-200";
    statusText.textContent = `${turnName}'s Turn`;
  }

  if (openingBadge) {
    if (latestMeta?.opening) {
      openingBadge.textContent = latestMeta.opening;
      openingBadge.classList.remove("hidden");
    } else {
      openingBadge.classList.add("hidden");
    }
  }

  if (inviteBanner) {
    const showInvite = !!(window.roomId && latestMeta?.state === "waiting" && !latestMeta?.isAI);
    inviteBanner.classList.toggle("hidden", !showInvite);
  }

  updatePlayerCards();
  updateCapturedPieces();

  if (latestMeta) {
    whiteStatus.textContent = latestMeta.whiteConnected
      ? latestMeta.white?.displayName || "Connected"
      : "Waiting...";
    whiteStatus.className = latestMeta.whiteConnected
      ? "font-medium text-emerald-400 mt-0.5 truncate"
      : "font-medium text-zinc-500 mt-0.5";

    blackStatus.textContent = latestMeta.blackConnected
      ? latestMeta.black?.displayName || "Connected"
      : "Waiting...";
    blackStatus.className = latestMeta.blackConnected
      ? "font-medium text-emerald-400 mt-0.5 truncate"
      : "font-medium text-zinc-500 mt-0.5";

    if (latestMeta.isAI) {
      initStockfish(latestMeta.aiDifficulty);
      if (!localAIMode && window.roomId) {
        magnusCoachCard?.classList.remove("hidden");
        chatCard?.classList.add("hidden");
        schedulePreHumanEval();
      }
    } else if (!localAIMode && window.roomId) {
      magnusCoachCard?.classList.add("hidden");
      chatCard?.classList.remove("hidden");
    }
  }
};

function attachSocketListeners() {
  socket.on("connect", () => {
    socket.emit("joinRoom", { roomId: window.roomId || null });
  });

  socket.on("playerRole", (role) => {
    onlineRoleBackup = role;
    if (localAIMode) return;
    playerRole = role;
    isFlipped = role === "b";
    showToast(`You are playing as ${role === "w" ? "White (First move)" : "Black"}`, "info");
    renderBoard();
    updateGameUI();
  });

  socket.on("spectatorRole", () => {
    onlineRoleBackup = null;
    if (localAIMode) return;
    playerRole = null;
    isFlipped = false;
    showToast("You are viewing match as Spectator", "info");
    renderBoard();
    updateGameUI();
  });

  socket.on("gameStart", (info) => {
    if (localAIMode) return;
    if (info?.isAI) {
      initStockfish(info.aiDifficulty);
      showToast(`Match started vs Master Ammar (Lv.${info.aiDifficulty})`, "success");
    } else {
      showToast("Both players connected — match started!", "success");
    }
    maybeTriggerAIMove();
  });

  socket.on("boardState", (fen) => {
    if (localAIMode) return;
    if (chess.fen() === fen) return;
    chess.load(fen);
    renderBoard();
    updateGameUI();
  });

  socket.on("gameMeta", (meta) => {
    if (localAIMode) return;
    updateGameUI(meta);
    maybeTriggerAIMove();
  });

  socket.on("timerTick", ({ white, black }) => {
    if (localAIMode) return;
    updateTimerDisplay(white, black);
  });

  socket.on("move", (move) => {
    if (localAIMode) return;
    applyMoveLocally(move);
  });

  socket.on("drawOffer", ({ fromName } = {}) => {
    if (drawBanner && drawOfferText) {
      drawOfferText.textContent = `${fromName || "Opponent"} offered a draw.`;
      drawBanner.classList.remove("hidden");
    }
    showToast(`${fromName || "Opponent"} offered a draw`, "info");
  });

  socket.on("drawDeclined", () => {
    showToast("Draw offer declined.", "warning");
  });

  socket.on("rematchRequested", ({ byName } = {}) => {
    showToast(`${byName || "Opponent"} wants a rematch! Click Rematch to accept.`, "info");
  });

  socket.on("errorMessage", (message) => {
    showToast(message, "error");
    playSound("error");
  });

  socket.on("chatMessage", ({ sender, text }) => {
    if (!chatMessages) return;
    const row = document.createElement("div");
    row.className = "chat-message";
    const nameSpan = document.createElement("strong");
    nameSpan.className = "text-emerald-400 mr-1.5";
    nameSpan.textContent = `${sender}:`;
    const bodySpan = document.createElement("span");
    bodySpan.textContent = text;
    row.appendChild(nameSpan);
    row.appendChild(bodySpan);
    chatMessages.appendChild(row);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  });

  socket.on("gameStatus", (status) => {
    if (localAIMode) return;
    if (typeof status === "string") {
      showToast(status, "info");
      return;
    }

    if (["checkmate", "timeout", "resign"].includes(status.type)) {
      playSound("end");
      showGameOverOverlay({
        title: `${status.winner} Wins!`,
        subtitle: status.message,
        isCheckmate: status.type === "checkmate",
        eloChange: status.eloChange,
        opening: status.opening,
        gameId: status.gameId,
      });
      updateGameUI();
    } else if (status.type === "check") {
      showToast(status.message, "warning");
    } else if (status.type === "draw") {
      playSound("end");
      showGameOverOverlay({
        title: "Game Drawn",
        subtitle: status.message,
        isCheckmate: false,
        eloChange: status.eloChange,
        opening: status.opening,
        gameId: status.gameId,
      });
    } else if (status.type === "reset") {
      document.getElementById("checkmate-overlay")?.remove();
      drawBanner?.classList.add("hidden");
      showToast(status.message, "info");
      lastMove = null;
      aiThinking = false;
      clearSelection();
      resetMoveHistory();
      chess.reset();
      renderBoard();
      updateGameUI();
    } else if (status.type === "disconnect") {
      showToast(status.message, "warning");
    }
  });
}

// UI Event Handlers
btnFlip?.addEventListener("click", () => {
  isFlipped = !isFlipped;
  renderBoard();
  updateGameUI();
  showToast(isFlipped ? "Flipped board to Black perspective" : "Flipped board to White perspective", "info");
});

function startLocalAIMatch() {
  localAIMode = true;
  playerRole = "w";
  isFlipped = false;
  lastMove = null;
  aiThinking = false;
  preHumanEval = null;
  preHumanEvalPromise = null;
  lastCoachState = null;
  coachHighlightSquares = null;
  accuracySamples = [];
  stockfishWorker?.postMessage("stop");
  clearSelection();
  resetMoveHistory();
  chess.reset();
  latestMeta = {
    isAI: true,
    aiDifficulty: 20,
    state: "playing",
    whiteConnected: true,
    blackConnected: true,
    white: { displayName: "You" },
    black: { displayName: "Master Ammar" },
    timeControlSeconds: 0,
  };
  if (practiceAILabel) practiceAILabel.textContent = "Ammar: ON";
  magnusCoachCard?.classList.remove("hidden");
  quickTipsCard?.classList.add("hidden");
  coachMoveBadge?.classList.add("hidden");
  if (coachAccuracyBadge) coachAccuracyBadge.textContent = "Acc: --";
  if (coachMessageEl) {
    coachMessageEl.textContent =
      "Make your opening move! I'm Master Ammar — I'll play in Magnus Carlsen's style to win and teach you every step.";
  }
  initStockfish(20);
  schedulePreHumanEval();
  renderBoard();
  updateGameUI();
  showToast("Master Ammar Coach & Opponent active! Your move.", "success");
}

btnCoachHint?.addEventListener("click", () => {
  if (!lastCoachState?.bestUci) {
    showToast("Play a move first so I can highlight improvements!", "info");
    return;
  }
  coachHighlightSquares = {
    from: lastCoachState.bestUci.slice(0, 2),
    to: lastCoachState.bestUci.slice(2, 4),
  };
  renderBoard();
  if (lastCoachState.bestSan) {
    showToast(`Stronger idea on your last turn: ${lastCoachState.bestSan}`, "info");
  }
});

btnCoachRetry?.addEventListener("click", () => {
  if (!localAIMode || aiThinking) return;
  if (chess.history().length < 2 && !(chess.turn() === "b" && chess.history().length >= 1)) {
    showToast("Play a move first before retrying.", "info");
    return;
  }
  // Undo Master Ammar's reply (if he moved) + student's last move
  if (chess.turn() === "w") chess.undo();
  chess.undo();
  coachHighlightSquares = null;
  lastCoachState = null;

  if (accuracySamples.length > 0) accuracySamples.pop();
  if (coachAccuracyBadge) {
    if (accuracySamples.length === 0) {
      coachAccuracyBadge.textContent = "Acc: --";
      coachMoveBadge?.classList.add("hidden");
    } else {
      const avg = Math.round(accuracySamples.reduce((a, b) => a + b, 0) / accuracySamples.length);
      coachAccuracyBadge.textContent = `Acc: ${avg}%`;
    }
  }

  clearSelection();
  resetMoveHistory();
  const remaining = chess.history();
  chess.reset();
  let prevMove = null;
  for (const san of remaining) {
    const m = chess.move(san);
    if (m) {
      recordMoveHistory(m);
      prevMove = { from: m.from, to: m.to };
    }
  }
  lastMove = prevMove;
  renderBoard();
  updateGameUI();
  schedulePreHumanEval();
  if (coachMessageEl) {
    coachMessageEl.textContent = "Okay, take it back—show me a stronger move here.";
  }
});

async function askMagnusQuestion() {
  const q = coachAskInput?.value?.trim();
  if (!q) return;
  coachAskInput.value = "";
  const legalSample = chess.moves().slice(0, 8);
  await fetchCoachComment({
    fen: chess.fen(),
    bestMove: lastCoachState?.bestSan || preHumanEval?.bestSan || null,
    evalText: lastCoachState?.evalText || null,
    motifs: lastCoachState?.motifs || [],
    legalSample,
    question: q,
  });
}

btnCoachAsk?.addEventListener("click", askMagnusQuestion);
coachAskInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") askMagnusQuestion();
});

btnPracticeAI?.addEventListener("click", () => {
  if (!localAIMode) {
    startLocalAIMatch();
  } else {
    localAIMode = false;
    aiThinking = false;
    coachHighlightSquares = null;
    stockfishWorker?.postMessage("stop");
    playerRole = onlineRoleBackup;
    isFlipped = playerRole === "b";
    lastMove = null;
    clearSelection();
    resetMoveHistory();
    chess.reset();
    latestMeta = null;
    if (practiceAILabel) practiceAILabel.textContent = "Master Ammar";
    magnusCoachCard?.classList.add("hidden");
    quickTipsCard?.classList.remove("hidden");
    socket?.emit("joinRoom", { roomId: null });
    renderBoard();
    updateGameUI();
    showToast("Switched back to online 2-player practice room.", "info");
  }
});

btnReset?.addEventListener("click", () => {
  if (localAIMode) {
    startLocalAIMatch();
    return;
  }
  if (confirm("Are you sure you want to restart the game?")) {
    socket?.emit("resetGame");
  }
});

btnResign?.addEventListener("click", () => {
  if (!playerRole) return;
  if (confirm("Resign this match? This counts as a loss.")) {
    socket?.emit("resign");
  }
});

btnDraw?.addEventListener("click", () => {
  if (!playerRole) return;
  socket?.emit("offerDraw");
  showToast("Draw offer sent to opponent.", "info");
});

btnAcceptDraw?.addEventListener("click", () => {
  drawBanner?.classList.add("hidden");
  socket?.emit("respondDraw", { accepted: true });
});

btnDeclineDraw?.addEventListener("click", () => {
  drawBanner?.classList.add("hidden");
  socket?.emit("respondDraw", { accepted: false });
});

btnCopyInvite?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    showToast("Invite link copied to clipboard!", "success");
  } catch {
    showToast(`Share this URL: ${window.location.href}`, "info");
  }
});

btnSoundToggle?.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundIcon.textContent = soundEnabled ? "🔊" : "🔇";
  if (typeof Howler !== "undefined") Howler.mute(!soundEnabled);
  showToast(soundEnabled ? "Sound enabled" : "Sound muted", "info");
});

boardThemeSelect?.addEventListener("change", (e) => applyBoardTheme(e.target.value));
pieceSetSelect?.addEventListener("change", (e) => applyPieceSet(e.target.value));
animSpeedSelect?.addEventListener("change", (e) => applyAnimSpeed(e.target.value));

// Keyboard shortcuts (F: flip board, M: mute sound, Escape: clear selection)
window.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

  if (e.key === "f" || e.key === "F") {
    btnFlip?.click();
  } else if (e.key === "m" || e.key === "M") {
    btnSoundToggle?.click();
  } else if (e.key === "Escape") {
    if (pendingPromotion) {
      cancelPromotionModal();
    } else {
      clearSelection();
      renderBoard();
    }
  }
});

document.getElementById("btn-copy-pgn")?.addEventListener("click", async () => {
  const pgn = chess.pgn();
  if (!pgn) {
    showToast("No moves to copy yet.", "info");
    return;
  }
  try {
    await navigator.clipboard.writeText(pgn);
    showToast("PGN copied to clipboard!", "success");
  } catch {
    showToast(pgn, "info");
  }
});

// Register PWA Service Worker
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

function sendChatText(text) {
  const clean = text?.trim();
  if (!clean) return;
  socket?.emit("chatMessage", clean);
}

chatSend?.addEventListener("click", () => {
  sendChatText(chatInput?.value);
  if (chatInput) chatInput.value = "";
});

chatInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    sendChatText(chatInput.value);
    chatInput.value = "";
  }
});

document.querySelectorAll("[data-quick-chat]").forEach((btn) => {
  btn.addEventListener("click", () => sendChatText(btn.dataset.quickChat));
});

// Initialize visuals immediately
applyBoardTheme(currentTheme);
applyPieceSet(currentPieceSet);
applyAnimSpeed(currentAnimSpeed);
renderBoard();
updateGameUI();

// Connect Socket.IO (authenticated rooms wait for Firebase token; /play connects immediately)
function connectSocket() {
  if (socket) return;
  socket = io({ auth: { token: window.__firebaseToken || null } });
  attachSocketListeners();
}

if (window.requireRoomAuth) {
  if (window.__firebaseToken) {
    connectSocket();
  } else {
    window.addEventListener("authReady", connectSocket, { once: true });
  }
} else {
  connectSocket();
}
