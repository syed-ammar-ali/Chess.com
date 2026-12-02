import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { animate, spring } from "https://cdn.jsdelivr.net/npm/animejs@4.5.0/dist/bundles/anime.esm.min.js";
import { playChessSound, unlockAudioOnGesture } from "/Javascripts/chessAudio.js";
import { launchVipFireworks, stopVipFireworks } from "/Javascripts/celebration.js";
import {
  pickMagnusBookMove,
  selectMagnusMove,
  uciToSan,
  gradeHumanMove,
  detectPositionMotifs,
} from "/Javascripts/magnusEngine.js";

unlockAudioOnGesture();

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
const btnPlyPrev = document.getElementById("btn-ply-prev");
const btnPlyNext = document.getElementById("btn-ply-next");
const btnPlyLive = document.getElementById("btn-ply-live");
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
const practiceVarietyCard = document.getElementById("practice-variety-card");
const practiceSetupSelect = document.getElementById("practice-setup-select");
const practiceSideSelect = document.getElementById("practice-side-select");
const practiceSkillSelect = document.getElementById("practice-skill-select");
const btnSurpriseSetup = document.getElementById("btn-surprise-setup");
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
let soundEnabled = localStorage.getItem("soundEnabled") !== "false";
let pendingPromotion = null;
let queuedPremove = null; // { from, to }
let premoveSourceSquare = null;
let isBoardInitialized = false;
let pieceElements = [];
let latestMeta = null;
let localAIMode = false;
let onlineRoleBackup = null;
let viewPly = null; // null = live position; integer = historical ply being inspected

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
let lastCoachPayload = null;
let gameEpoch = 0;
let coachSeq = 0;
let practiceBasePly = 0;
let practiceStartFen = null;
let lastAppliedSkill = null;

const PRACTICE_SETUPS =
  window.CHESS_SETUPS && Object.keys(window.CHESS_SETUPS).length
    ? window.CHESS_SETUPS
    : { standard: { label: "Standard Starting Position", moves: [] } };

const COACH_LANG_ORDER = ["en", "id", "id-en"];
const COACH_UI_COPY = {
  en: {
    pillLabel: "EN",
    name: "English",
    welcome: "Make your opening move! I'll play and coach every step.",
    analyzing: "Master Ammar is analyzing...",
    fallback: "Focus on piece activity and keeping your king safe.",
    retry: "Move taken back — try a stronger continuation.",
    placeholder: "Ask Master Ammar...",
    switched: "Coach language: English",
  },
  id: {
    pillLabel: "ID",
    name: "Bahasa Indonesia",
    welcome: "Ayo buat langkah pembukaanmu! Saya akan bermain dan melatih setiap langkah.",
    analyzing: "Master Ammar sedang menganalisis...",
    fallback: "Fokus pada aktivitas perwira dan jaga keamanan rajamu.",
    retry: "Langkah ditarik kembali — coba kelanjutan yang lebih kuat.",
    placeholder: "Tanya Master Ammar...",
    switched: "Bahasa Coach: Indonesia",
  },
  "id-en": {
    pillLabel: "MIX",
    name: "Indoglish (Indo + EN)",
    welcome: "Yuk buat opening move kamu! Aku main sambil coach tiap step ya.",
    analyzing: "Master Ammar lagi analyze bentar...",
    fallback: "Fokus ke piece activity sama keep your king safe dulu ya.",
    retry: "Langkahnya di-undo — coba cari line yang lebih strong!",
    placeholder: "Tanya Master Ammar (Indo / EN)...",
    switched: "Coach Talk: Indo + English",
  },
};

const savedCoachLang = localStorage.getItem("chess_coach_lang");
let coachLanguage = COACH_LANG_ORDER.includes(savedCoachLang) ? savedCoachLang : "en";

function getCoachCopy() {
  return COACH_UI_COPY[coachLanguage] || COACH_UI_COPY.en;
}

function getBotMoodName(difficulty = 12) {
  const skill = Number(difficulty) || 12;
  if (skill <= 6) return "Warmup";
  if (skill <= 13) return "Trickster";
  if (skill <= 17) return "Fierce";
  return "Final Boss";
}

let autoInviteHandledForRoom = null;

const VALID_PIECE_SETS = ["cburnett", "merida", "alpha", "maestro"];
const VALID_THEMES = ["classic", "walnut", "rosewood", "emerald", "ice", "midnight"];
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
  document.body.classList.remove("theme-walnut", "theme-rosewood", "theme-emerald", "theme-ice", "theme-midnight");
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

// Acoustic Wooden Audio & Mobile Haptics
const playSound = (name) => {
  playChessSound(name, { enabled: soundEnabled, haptic: true });
};

// Toast Notifications (Crisp Token Borders, No Emojis)
function showToast(message, type = "info") {
  const styles = {
    info: "bg-[#181a1d] border-[#2a2e33] text-[#edeae4]",
    success: "bg-[#1b2816] border-[#6b993f] text-[#edf5e4]",
    warning: "bg-[#2b2314] border-[#d4a345] text-[#f7e6bf]",
    error: "bg-[#311719] border-[#d94f4f] text-[#fca5a5]",
  };
  const dotColors = {
    info: "bg-[#8c929c]",
    success: "bg-[#81b64c]",
    warning: "bg-[#d4a345]",
    error: "bg-[#d94f4f]",
  };

  const toast = document.createElement("div");
  toast.className = `pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-md border shadow-xl text-xs font-medium opacity-0 ${styles[type] || styles.info}`;
  toast.innerHTML = `<span class="w-2 h-2 rounded-full shrink-0 ${dotColors[type] || dotColors.info}"></span><span class="flex-1"></span>`;
  toast.querySelector("span.flex-1").textContent = message;

  toastContainer.appendChild(toast);

  animate(toast, {
    opacity: [0, 1],
    translateY: [10, 0],
    duration: 200,
    ease: "outCubic",
  });

  setTimeout(() => {
    animate(toast, {
      opacity: [1, 0],
      translateY: [0, 8],
      duration: 180,
      ease: "inCubic",
      onComplete: () => toast.remove(),
    });
  }, 3600);
}

// Stockfish Web Worker (Queue-based for MultiPV + Magnus Coach + Room AI)
function initStockfish(difficulty = 10) {
  const clampedSkill = Math.min(20, Math.max(0, Number(difficulty) || 10));
  if (stockfishWorker) {
    if (lastAppliedSkill !== clampedSkill) {
      lastAppliedSkill = clampedSkill;
      stockfishWorker.postMessage(`setoption name Skill Level value ${clampedSkill}`);
    }
    return sfReadyPromise;
  }
  if (typeof Worker === "undefined") return sfReadyPromise;

  lastAppliedSkill = clampedSkill;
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
  stockfishWorker.postMessage(`setoption name Skill Level value ${clampedSkill}`);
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
  const aiColor = latestMeta?.aiColor || "b";
  const myTurn = localAIMode ? playerRole || "w" : aiColor === "w" ? "b" : "w";
  if ((!localAIMode && !latestMeta?.isAI) || chess.turn() !== myTurn || chess.isGameOver()) return;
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

function setCoachText(text) {
  if (coachMessageEl) coachMessageEl.textContent = text;
  const mobileLine = document.getElementById("mobile-coach-line");
  if (mobileLine) mobileLine.textContent = text;
}

function updateCoachBadgeUI(classification, cpLoss) {
  if (!coachMoveBadge || !coachAccuracyBadge) return;
  const styles = {
    Best: "bg-[#1b2816] text-[#81b64c] border border-[#6b993f]/50",
    Good: "bg-[#182633] text-[#7dd3fc] border border-[#38bdf8]/40",
    Inaccuracy: "bg-[#2b2314] text-[#d4a345] border border-[#d4a345]/50",
    Mistake: "bg-[#301e14] text-[#fb923c] border border-[#f97316]/50",
    Blunder: "bg-[#311719] text-[#f87171] border border-[#d94f4f]/50",
  };
  const symbols = { Best: "Best", Good: "Good", Inaccuracy: "Inaccuracy", Mistake: "Mistake", Blunder: "Blunder" };
  const label = symbols[classification] || classification;
  const badgeClass = `text-[10px] font-bold px-1.5 py-0.5 rounded ${styles[classification] || "bg-[#202327] text-[#edeae4]"}`;
  coachMoveBadge.textContent = label;
  coachMoveBadge.className = badgeClass;
  coachMoveBadge.classList.remove("hidden");

  const mobileBadge = document.getElementById("mobile-coach-badge");
  if (mobileBadge) {
    mobileBadge.textContent = label;
    mobileBadge.className = `${badgeClass} shrink-0`;
    mobileBadge.classList.remove("hidden");
  }

  // Compute approximate accuracy score from average centipawn loss
  const moveAcc = Math.max(10, Math.min(100, Math.round(103 * Math.exp(-0.004 * (cpLoss || 0)))));
  accuracySamples.push(moveAcc);
  const avg = Math.round(accuracySamples.reduce((a, b) => a + b, 0) / accuracySamples.length);
  coachAccuracyBadge.textContent = `Acc: ${avg}%`;
  const mobileAcc = document.getElementById("mobile-coach-acc");
  if (mobileAcc) mobileAcc.textContent = `${avg}%`;
}

function syncCoachLanguageUI() {
  const copy = getCoachCopy();
  document.querySelectorAll("[data-coach-lang]").forEach((btn) => {
    const active = btn.dataset.coachLang === coachLanguage;
    btn.classList.toggle("bg-[#d4a345]", active);
    btn.classList.toggle("text-[#111214]", active);
    btn.classList.toggle("text-[#8c929c]", !active);
    btn.classList.toggle("hover:text-[#edeae4]", !active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
  document.querySelectorAll("[data-cycle-coach-lang]").forEach((btn) => {
    btn.textContent = copy.pillLabel;
    btn.title = `Coach language: ${copy.name} (tap to switch)`;
  });
  if (coachAskInput) {
    coachAskInput.placeholder = copy.placeholder;
  }
}

async function fetchCoachComment(payload, epoch = gameEpoch) {
  if (!coachMessageEl) return;
  const seq = ++coachSeq;
  lastCoachPayload = { ...payload };
  const copy = getCoachCopy();
  setCoachText(copy.analyzing);
  try {
    const res = await fetch("/api/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        language: coachLanguage,
        studentColor: playerRole === "b" ? "Black" : "White",
      }),
    });
    const data = await res.json();
    if (seq !== coachSeq || epoch !== gameEpoch) return;
    if (data?.opening && localAIMode && latestMeta && latestMeta.opening !== data.opening) {
      latestMeta.opening = data.opening;
      updateGameUI();
    }
    if (data?.text) {
      setCoachText(data.text);
    }
  } catch {
    if (seq === coachSeq && epoch === gameEpoch) {
      setCoachText(copy.fallback);
    }
  }
}

function setCoachLanguage(lang) {
  if (!COACH_LANG_ORDER.includes(lang) || lang === coachLanguage) return;
  coachLanguage = lang;
  localStorage.setItem("chess_coach_lang", lang);
  syncCoachLanguageUI();
  const copy = getCoachCopy();
  showToast(copy.switched, "info");
  if (lastCoachPayload && (localAIMode || latestMeta?.isAI) && chess.history().length > 0) {
    fetchCoachComment(lastCoachPayload, gameEpoch);
  } else if (chess.history().length === 0) {
    setCoachText(copy.welcome);
  }
}

async function triggerLocalAIFirstMove(epoch = gameEpoch) {
  const aiColor = playerRole === "b" ? "w" : "b";
  if (!localAIMode || aiThinking || chess.turn() !== aiColor || chess.isGameOver()) return;
  aiThinking = true;
  try {
    const fen = chess.fen();
    const depth = Math.min(18, Math.max(4, latestMeta?.aiDifficulty || 14));
    const search = await runStockfishSearch(fen, { depth, multipv: 3 });
    if (epoch !== gameEpoch || !localAIMode || chess.turn() !== aiColor || chess.isGameOver()) return;

    const bookMove = pickMagnusBookMove(fen);
    const chosen = bookMove || selectMagnusMove(fen, search.candidates);
    if (chosen) {
      await new Promise((r) => setTimeout(r, 220));
      if (epoch !== gameEpoch || !localAIMode || chess.turn() !== aiColor || chess.isGameOver()) return;
      applyMoveLocally(chosen, { emitGameOver: true });
      tryExecutePremove();
      schedulePreHumanEval();
    }
  } finally {
    if (epoch === gameEpoch) aiThinking = false;
  }
}

async function handleMagnusAITurn(fenBeforeHuman, humanMoveResult) {
  if (!localAIMode || aiThinking) return;
  const epoch = gameEpoch;
  const aiColor = playerRole === "b" ? "w" : "b";
  aiThinking = true;

  try {
    // 1. Ensure we have pre-move evaluation from before human played
    let pre = preHumanEval?.fen === fenBeforeHuman ? preHumanEval : null;
    if (!pre && preHumanEvalPromise) {
      const resolved = await preHumanEvalPromise;
      if (epoch !== gameEpoch) return;
      if (resolved?.fen === fenBeforeHuman) pre = resolved;
    }
    if (!pre) {
      const res = await runStockfishSearch(fenBeforeHuman, { depth: 10, multipv: 1 });
      if (epoch !== gameEpoch) return;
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
      return;
    }

    // 2. Analyze human's move + get top 3 candidates for Master Ammar in one search
    const depth = Math.min(18, Math.max(4, latestMeta?.aiDifficulty || 14));
    const postSearch = await runStockfishSearch(fenAfterHuman, { depth, multipv: 3 });
    if (epoch !== gameEpoch || !localAIMode || chess.turn() !== aiColor || chess.isGameOver()) return;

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

    if (magnusMove && localAIMode && chess.turn() === aiColor && !chess.isGameOver()) {
      await new Promise((r) => setTimeout(r, 220));
      if (epoch !== gameEpoch || !localAIMode || chess.turn() !== aiColor || chess.isGameOver()) return;
      applyMoveLocally(magnusMove, { emitGameOver: true });
      tryExecutePremove();
    }

    // 4. Ask Gemini Magnus Coach in background without blocking board input
    if (localAIMode && epoch === gameEpoch) {
      fetchCoachComment({
        fen: fenAfterHuman,
        yourMove: humanMoveResult?.san,
        bestMove: pre.bestSan,
        magnusMove: magnusMove?.san || null,
        classification: grade.classification,
        cpLoss: grade.cpLoss,
        evalText: grade.evalText,
        motifs,
      }, epoch);
      schedulePreHumanEval();
    }
  } finally {
    if (epoch === gameEpoch) aiThinking = false;
  }
}

async function maybeTriggerAIMove() {
  if (localAIMode) return; // Handled by handleMagnusAITurn
  const aiColor = latestMeta?.aiColor || "b";
  if (
    !latestMeta?.isAI ||
    latestMeta?.state !== "playing" ||
    chess.turn() !== aiColor ||
    chess.isGameOver() ||
    aiThinking
  ) {
    return;
  }
  const epoch = gameEpoch;
  aiThinking = true;
  try {
    const fen = chess.fen();
    const depth = Math.min(18, Math.max(4, latestMeta.aiDifficulty || 12));
    const postSearch = await runStockfishSearch(fen, { depth, multipv: 3 });
    if (epoch !== gameEpoch || latestMeta?.state !== "playing" || chess.turn() !== aiColor) return;

    // Grade student's move & deliver coaching in room AI matches too
    if (lastRoomHumanTurn && magnusCoachCard) {
      let pre = preHumanEval?.fen === lastRoomHumanTurn.fenBefore ? preHumanEval : null;
      if (!pre && preHumanEvalPromise) {
        const resolved = await preHumanEvalPromise;
        if (epoch !== gameEpoch) return;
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
        const humanSan = lastRoomHumanTurn.result?.san;
        lastRoomHumanTurn = null;

        if (chosen && latestMeta?.state === "playing" && chess.turn() === aiColor) {
          await new Promise((r) => setTimeout(r, 240));
          if (epoch !== gameEpoch || latestMeta?.state !== "playing" || chess.turn() !== aiColor) return;
          socket?.emit("aiMove", chosen);
        }
        fetchCoachComment({
          fen,
          yourMove: humanSan,
          bestMove: pre.bestSan,
          magnusMove: chosen?.san || null,
          classification: grade.classification,
          cpLoss: grade.cpLoss,
          evalText: grade.evalText,
          motifs,
        }, epoch);
        return;
      }
    }

    const bookMove = pickMagnusBookMove(fen);
    const chosen = bookMove || selectMagnusMove(fen, postSearch.candidates);
    if (chosen && latestMeta?.state === "playing" && chess.turn() === aiColor) {
      await new Promise((r) => setTimeout(r, 240));
      if (epoch !== gameEpoch || latestMeta?.state !== "playing" || chess.turn() !== aiColor) return;
      socket?.emit("aiMove", chosen);
    }
  } finally {
    if (epoch === gameEpoch) aiThinking = false;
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

// Capture Micro-jolt (Subtle Wooden Board Impact, No Neon Fireworks)
function spawnCaptureStrike(squareNotation) {
  const sq = boardElement.querySelector(`[data-square="${squareNotation}"]`);
  if (!sq) return;

  boardElement.classList.remove("shake-hit");
  void boardElement.offsetWidth;
  boardElement.classList.add("shake-hit");
  setTimeout(() => boardElement.classList.remove("shake-hit"), 160);
}

// King Check Warning Jolt
function triggerCheckAnimation() {
  const kingEl = pieceElements.find(
    (e) => e.dataset.type === "k" && e.dataset.color === chess.turn()
  );
  if (kingEl) {
    kingEl.classList.remove("king-in-check");
    void kingEl.offsetWidth;
    kingEl.classList.add("king-in-check");
    setTimeout(() => kingEl.classList.remove("king-in-check"), 520);
  }
}

// Game Over Overlay
function showGameOverOverlay({
  title,
  subtitle,
  isCheckmate = false,
  eloChange = null,
  opening = null,
  gameId = null,
  vipWin = false,
}) {
  document.getElementById("checkmate-overlay")?.remove();
  stopVipFireworks();

  const isRoomGame = !!window.roomId;
  const showVipCelebration = Boolean(vipWin && window.__isVip === true);
  if (showVipCelebration) {
    launchVipFireworks({ durationMs: 5000 });
  }

  let eloHtml = "";
  if (eloChange && (eloChange.white !== 0 || eloChange.black !== 0)) {
    const myDelta = playerRole === "b" ? eloChange.black : eloChange.white;
    const sign = myDelta >= 0 ? "+" : "";
    const deltaColor = myDelta >= 0 ? "text-[#81b64c]" : "text-[#d94f4f]";
    eloHtml = `<div class="mono-num text-xs font-bold ${deltaColor} mb-2">Rating: ${sign}${myDelta} ELO</div>`;
  }

  const vipBannerHtml = showVipCelebration
    ? `<div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#2b2314] border border-[#d4a345]/60 text-[10px] font-bold uppercase tracking-wider text-[#d4a345] mb-2">VIP · Queen of the Board</div>`
    : "";

  const reviewBtnHtml =
    gameId && window.__currentUser
      ? `<a href="/review/${encodeURIComponent(gameId)}" class="min-h-[42px] px-4 py-2 rounded-md bg-[#d4a345] hover:bg-[#dfa942] text-[#111214] font-bold text-xs flex items-center justify-center transition">Review</a>`
      : "";

  const lobbyBtnHtml = isRoomGame
    ? `<a href="${window.__currentUser ? "/lobby" : "/"}" class="min-h-[42px] px-4 py-2 rounded-md bg-[#202327] hover:bg-[#2a2e33] text-[#edeae4] font-semibold text-xs border border-[#2a2e33] flex items-center justify-center transition">${window.__currentUser ? "Lobby" : "Home"}</a>`
    : "";

  const badgeStroke = showVipCelebration ? "#d4a345" : isCheckmate ? "#81b64c" : "#d4a345";
  const badgeIcon =
    isCheckmate || showVipCelebration
      ? `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="${badgeStroke}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19h14"/><path d="M7 16h10l1-8-3 2-3-5-3 5-3-2 1 8Z"/></svg>`
      : `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#d4a345" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`;

  const overlay = document.createElement("div");
  overlay.id = "checkmate-overlay";
  overlay.innerHTML = `
    <div class="checkmate-card">
      <div class="w-12 h-12 rounded-md bg-[#202327] border ${showVipCelebration ? "border-[#d4a345]/60 bg-[#2b2314]" : "border-[#2a2e33]"} flex items-center justify-center mx-auto mb-3">${badgeIcon}</div>
      ${vipBannerHtml}
      <h2 class="text-xl font-extrabold text-[#edeae4] tracking-tight mb-1"></h2>
      <p class="text-xs text-[#8c929c] mb-2"></p>
      ${eloHtml}
      <div class="opening-slot text-xs text-[#8c929c] mb-4"></div>
      <div class="grid grid-cols-2 gap-2">
        <button id="overlay-new-game"
          class="min-h-[42px] px-4 py-2 rounded-md bg-[#6b993f] hover:bg-[#77a947] text-white font-bold text-xs transition cursor-pointer">
          ${isRoomGame ? "Rematch" : "Play Again"}
        </button>
        ${reviewBtnHtml}
        ${lobbyBtnHtml}
        <button id="overlay-inspect"
          class="min-h-[42px] px-4 py-2 rounded-md bg-[#202327] hover:bg-[#2a2e33] text-[#edeae4] font-semibold text-xs border border-[#2a2e33] transition cursor-pointer">
          Inspect Board
        </button>
      </div>
    </div>
  `;
  overlay.querySelector("h2").textContent = title;
  overlay.querySelector("p").textContent = subtitle;
  const opSlot = overlay.querySelector(".opening-slot");
  if (opSlot) {
    if (opening) opSlot.textContent = opening;
    else opSlot.classList.add("hidden");
  }
  document.body.appendChild(overlay);

  overlay.querySelector("#overlay-new-game").addEventListener("click", () => {
    stopVipFireworks();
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
      duration: 180,
      ease: "inQuad",
      onComplete: () => overlay.remove(),
    });
  });

  animate(overlay, {
    opacity: [0, 1],
    duration: 220,
    ease: "outQuad",
  });
  animate(overlay.querySelector(".checkmate-card"), {
    scale: [0.92, 1],
    duration: 280,
    ease: spring({ bounce: 0.25, duration: 280 }),
  });
}

let suppressClickUntil = 0;

function getSquareAtClientPoint(clientX, clientY) {
  const rect = boardElement.getBoundingClientRect();
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return null;
  }
  const c = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
  const r = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));
  const fileChar = isFlipped ? String.fromCharCode(104 - c) : String.fromCharCode(97 + c);
  const rankNum = isFlipped ? 1 + r : 8 - r;
  return `${fileChar}${rankNum}`;
}

function attachPiecePointerDrag(el) {
  el.addEventListener("pointerdown", (downEvt) => {
    if (downEvt.pointerType === "mouse" && downEvt.button !== 0) return;
    if (isViewingHistoryActive()) return;
    const fromSquare = el.dataset.square;
    const isMyPiece = playerRole && playerRole === el.dataset.color && !chess.isGameOver();
    if (!isMyPiece || !fromSquare) return;
    const isPremoveDrag = chess.turn() !== playerRole;

    const startX = downEvt.clientX;
    const startY = downEvt.clientY;
    const isTouch = downEvt.pointerType === "touch";
    const yOffset = isTouch ? -26 : 0;

    let dragging = false;
    let floating = null;
    let hoveredSquare = null;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      el.classList.remove("dragging-ghost");
      if (hoveredSquare) {
        boardElement.querySelector(`[data-square="${hoveredSquare}"]`)?.classList.remove("drag-target");
        hoveredSquare = null;
      }
      if (floating) {
        floating.remove();
        floating = null;
      }
    };

    const positionFloating = (cx, cy) => {
      if (!floating) return;
      const size = floating.offsetWidth;
      floating.style.left = `${cx - size / 2}px`;
      floating.style.top = `${cy + yOffset - size / 2}px`;
    };

    const onMove = (moveEvt) => {
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;

      if (!dragging) {
        if (Math.hypot(dx, dy) < 6) return;
        dragging = true;
        if (isPremoveDrag) {
          premoveSourceSquare = fromSquare;
          renderBoard();
        } else {
          selectSquare(fromSquare);
        }

        const sqRect = boardElement.getBoundingClientRect();
        const sqSize = (sqRect.width / 8) * (isTouch ? 1.24 : 1.12);
        floating = document.createElement("div");
        floating.className = "floating-drag-piece";
        floating.style.width = `${sqSize}px`;
        floating.style.height = `${sqSize}px`;
        floating.style.backgroundImage = el.style.backgroundImage;
        document.body.appendChild(floating);
        el.classList.add("dragging-ghost");
      }

      moveEvt.preventDefault();
      positionFloating(moveEvt.clientX, moveEvt.clientY);

      const targetSq = getSquareAtClientPoint(moveEvt.clientX, moveEvt.clientY + yOffset);
      if (targetSq !== hoveredSquare) {
        if (hoveredSquare) {
          boardElement.querySelector(`[data-square="${hoveredSquare}"]`)?.classList.remove("drag-target");
        }
        hoveredSquare = targetSq;
        const highlightOk = hoveredSquare && (isPremoveDrag ? hoveredSquare !== fromSquare : legalMoves.some((m) => m.to === hoveredSquare));
        if (highlightOk) {
          boardElement.querySelector(`[data-square="${hoveredSquare}"]`)?.classList.add("drag-target");
        }
      }
    };

    const onUp = (upEvt) => {
      if (!dragging) {
        cleanup();
        return;
      }
      const targetSq = getSquareAtClientPoint(upEvt.clientX, upEvt.clientY + yOffset);
      cleanup();
      suppressClickUntil = Date.now() + 90;

      if (isPremoveDrag) {
        if (targetSq && targetSq !== fromSquare) {
          setPremove(fromSquare, targetSq);
        } else {
          premoveSourceSquare = null;
          renderBoard();
        }
        return;
      }

      if (targetSq && targetSq !== fromSquare) {
        if (legalMoves.some((m) => m.to === targetSq)) {
          // Snap piece immediately so slide animation doesn't double-travel after finger drop
          const c = isFlipped ? 104 - targetSq.charCodeAt(0) : targetSq.charCodeAt(0) - 97;
          const r = isFlipped ? parseInt(targetSq[1], 10) - 1 : 8 - parseInt(targetSq[1], 10);
          el.style.left = `${c * 12.5}%`;
          el.style.top = `${r * 12.5}%`;
          attemptMove(fromSquare, targetSq);
        } else {
          playSound("error");
          clearSelection();
          renderBoard();
        }
      }
    };

    const onCancel = () => cleanup();

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  });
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

      squareElement.addEventListener("click", (e) => {
        if (Date.now() < suppressClickUntil) return;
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

const getStartFenForReplay = () => (localAIMode ? practiceStartFen : latestMeta?.startFen || null);

const isViewingHistoryActive = () =>
  viewPly !== null && viewPly < chess.history().length;

const getDisplayPosition = () => {
  const fullHistory = chess.history({ verbose: true });
  const totalPlies = fullHistory.length;
  if (viewPly === null || viewPly >= totalPlies) {
    return {
      isViewingHistory: false,
      ply: totalPlies,
      totalPlies,
      boardChess: chess,
      highlightMove: lastMove,
    };
  }
  const targetPly = Math.max(0, viewPly);
  const startFen = getStartFenForReplay();
  const replay = startFen ? new Chess(startFen) : new Chess();
  let replayLastMove = null;
  for (let i = 0; i < targetPly; i++) {
    const m = replay.move(fullHistory[i].san);
    if (m) replayLastMove = { from: m.from, to: m.to };
  }
  return {
    isViewingHistory: true,
    ply: targetPly,
    totalPlies,
    boardChess: replay,
    highlightMove: replayLastMove,
  };
};

function syncMoveHistoryUI() {
  const { isViewingHistory, ply, totalPlies } = getDisplayPosition();
  if (moveCount) {
    moveCount.textContent = isViewingHistory
      ? `${ply}/${totalPlies}`
      : `${totalPlies} ${totalPlies === 1 ? "move" : "moves"}`;
  }
  if (btnPlyPrev) btnPlyPrev.disabled = totalPlies === 0 || ply <= 0;
  if (btnPlyNext) btnPlyNext.disabled = !isViewingHistory;
  if (btnPlyLive) {
    btnPlyLive.disabled = !isViewingHistory;
    btnPlyLive.classList.toggle("bg-[#d4a345]", isViewingHistory);
    btnPlyLive.classList.toggle("text-[#111214]", isViewingHistory);
    btnPlyLive.classList.toggle("bg-[#202327]", !isViewingHistory);
    btnPlyLive.classList.toggle("text-[#8c929c]", !isViewingHistory);
  }
  if (moveHistoryBody) {
    const activeTarget = totalPlies > 0 ? String(ply) : null;
    moveHistoryBody.querySelectorAll("[data-ply]").forEach((cell) => {
      const isActive = activeTarget !== null && cell.dataset.ply === activeTarget;
      cell.classList.toggle("bg-[#d4a345]/25", isActive);
      cell.classList.toggle("text-[#f7e6bf]", isActive);
    });
  }
}

function setViewPly(ply) {
  const totalPlies = chess.history().length;
  if (ply === null || ply >= totalPlies) {
    viewPly = null;
  } else {
    viewPly = Math.max(0, ply);
  }
  clearSelection();
  renderBoard();
}

function stepHistory(delta) {
  const totalPlies = chess.history().length;
  if (totalPlies === 0) return;
  const current = viewPly === null || viewPly >= totalPlies ? totalPlies : viewPly;
  const next = current + delta;
  if (next >= totalPlies) {
    setViewPly(null);
  } else if (next <= 0) {
    setViewPly(0);
  } else {
    setViewPly(next);
  }
}

const renderBoard = (moveResult = null) => {
  if (!isBoardInitialized) {
    initBoard();
    isBoardInitialized = true;
  }

  updateBoardSquares();

  const { isViewingHistory, boardChess, highlightMove } = getDisplayPosition();
  const board = boardChess.board();

  let checkKingSquare = null;
  if (boardChess.isCheck()) {
    const checkedTurn = boardChess.turn();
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
    sq.classList.remove(
      "last-move",
      "selected",
      "in-check",
      "best-move-from",
      "best-move-to",
      "premove-from",
      "premove-to"
    );

    if (highlightMove && (highlightMove.from === squareNotation || highlightMove.to === squareNotation)) {
      sq.classList.add("last-move");
    }
    if (!isViewingHistory && queuedPremove?.from === squareNotation) {
      sq.classList.add("premove-from");
    }
    if (!isViewingHistory && queuedPremove?.to === squareNotation) {
      sq.classList.add("premove-to");
    }
    if (!isViewingHistory && coachHighlightSquares?.from === squareNotation) {
      sq.classList.add("best-move-from");
    }
    if (!isViewingHistory && coachHighlightSquares?.to === squareNotation) {
      sq.classList.add("best-move-to");
    }
    if (!isViewingHistory && (selectedSquare === squareNotation || premoveSourceSquare === squareNotation)) {
      sq.classList.add("selected");
    }
    if (checkKingSquare === squareNotation) {
      sq.classList.add("in-check");
    }

    sq.querySelector(".move-hint")?.remove();

    const legalMove = !isViewingHistory && legalMoves.find((m) => m.to === squareNotation);
    if (legalMove) {
      const isCapture = !!legalMove.captured || !!boardChess.get(squareNotation);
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

  if (!isViewingHistory && moveResult?.captured) {
    const capturedSquare = moveResult.flags?.includes("e")
      ? `${moveResult.to[0]}${moveResult.from[1]}`
      : moveResult.to;
    spawnCaptureStrike(capturedSquare);
  }
  if (!isViewingHistory && moveResult?.to) {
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

      attachPiecePointerDrag(el);

      el.addEventListener("click", () => {
        if (Date.now() < suppressClickUntil) return;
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

    const canMove = !isViewingHistory && playerRole === np.color && chess.turn() === playerRole;
    np.element.classList.toggle("draggable", canMove);
    np.element.draggable = false;
    np.element.style.opacity = "1";

    pieceElements.push(np.element);
  });

  updateCapturedPieces(boardChess);
  syncMoveHistoryUI();
};

function setPremove(from, to) {
  if (!from || !to || from === to) return;
  queuedPremove = { from, to };
  premoveSourceSquare = null;
  renderBoard();
}

function clearPremove() {
  if (!queuedPremove && !premoveSourceSquare) return;
  queuedPremove = null;
  premoveSourceSquare = null;
  renderBoard();
}

function tryExecutePremove() {
  if (!queuedPremove || !playerRole || chess.turn() !== playerRole || chess.isGameOver()) {
    return false;
  }
  const { from, to } = queuedPremove;
  queuedPremove = null;
  premoveSourceSquare = null;

  const piece = chess.get(from);
  if (!piece || piece.color !== playerRole) {
    renderBoard();
    return false;
  }

  const legal = chess.moves({ square: from, verbose: true }).find((m) => m.to === to);
  if (!legal) {
    renderBoard();
    return false;
  }

  const targetRank = parseInt(to[1], 10);
  const needsPromo =
    piece.type === "p" &&
    ((piece.color === "w" && targetRank === 8) || (piece.color === "b" && targetRank === 1));

  setTimeout(() => {
    if (playerRole === chess.turn() && !chess.isGameOver()) {
      sendMove(needsPromo ? { from, to, promotion: "q" } : { from, to });
    }
  }, 35);
  return true;
}

const handleSquareClick = (squareNotation) => {
  if (isViewingHistoryActive()) {
    showToast("Viewing move history — tap Live to resume.", "info");
    return;
  }
  if (!playerRole) return;

  // Queue or cancel premove when waiting for opponent's move
  if (chess.turn() !== playerRole && !chess.isGameOver()) {
    if (premoveSourceSquare) {
      if (premoveSourceSquare === squareNotation) {
        clearPremove();
      } else {
        setPremove(premoveSourceSquare, squareNotation);
      }
      return;
    }
    if (queuedPremove) {
      clearPremove();
      return;
    }
    const piece = chess.get(squareNotation);
    if (piece && piece.color === playerRole) {
      premoveSourceSquare = squareNotation;
      renderBoard();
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
      "p-2.5 rounded-md bg-[#202327] hover:bg-[#1b2816] border border-[#2a2e33] hover:border-[#6b993f] transition flex flex-col items-center gap-1 group cursor-pointer";
    btn.innerHTML = `
      <img src="${getPieceSVG(p.type, color)}" alt="${p.label}" class="w-11 h-11 drop-shadow group-hover:scale-105 transition-transform" />
      <span class="text-[10px] text-[#8c929c] font-semibold uppercase tracking-wider">${p.label}</span>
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
  const aiColor = latestMeta?.aiColor || "b";
  if (latestMeta?.isAI && chess.turn() !== aiColor) {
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

  viewPly = null;
  lastMove = move;
  drawBanner?.classList.add("hidden");

  const isCheck = chess.isCheck() && !chess.isCheckmate();
  if (result) {
    if (isCheck) {
      playSound("check");
    } else if (result.flags?.includes("k") || result.flags?.includes("q")) {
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

  if (isCheck) {
    triggerCheckAnimation();
  }

  if (emitGameOver && chess.isGameOver()) {
    queuedPremove = null;
    premoveSourceSquare = null;
    if (chess.isCheckmate()) {
      const winner = chess.turn() === (playerRole || "w") ? "Master Ammar" : "You";
      const vipWin = winner === "You" && window.__isVip === true;
      playSound(vipWin ? "vipWin" : "end");
      showGameOverOverlay({
        title: `${winner} ${winner === "You" ? "Win!" : "Wins!"}`,
        subtitle: `Checkmate! ${winner} won the match.`,
        isCheckmate: true,
        opening: latestMeta?.opening || null,
        vipWin,
      });
    } else {
      playSound("end");
      showGameOverOverlay({
        title: "Game Drawn",
        subtitle: chess.isStalemate() ? "Draw by stalemate!" : "Game drawn.",
        isCheckmate: false,
      });
    }
    return result;
  }

  if (!localAIMode) {
    tryExecutePremove();
  }

  maybeTriggerAIMove();
  return result;
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

const updateCapturedPieces = (boardChess = chess) => {
  const fullSet = {
    w: { p: 8, r: 2, n: 2, b: 2, q: 1 },
    b: { p: 8, r: 2, n: 2, b: 2, q: 1 },
  };

  const currentBoard = boardChess.board();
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
  const whiteAdv = diff > 0 ? `<span class="mono-num ml-1 text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#202327] text-[#81b64c]">+${diff}</span>` : "";
  const blackAdv = diff < 0 ? `<span class="mono-num ml-1 text-[10px] font-bold px-1.5 py-0.2 rounded bg-[#202327] text-[#81b64c]">+${Math.abs(diff)}</span>` : "";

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
      const youTag = playerRole === color && data.displayName !== "You" ? " · You" : "";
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
      ? "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-[#1b2816] text-[#81b64c]"
      : "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-[#202327] text-[#8c929c]";

  opponentBadge.textContent = topColor === "w" ? "White" : "Black";
  opponentBadge.className =
    playerRole === topColor
      ? "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-[#1b2816] text-[#81b64c]"
      : "text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider bg-[#202327] text-[#8c929c]";

  renderAvatar(playerAvatar, bottomColor, bottomData);
  renderAvatar(opponentAvatar, topColor, topData);

  const currentTurn = chess.turn();
  if (currentTurn === bottomColor) {
    playerTurnIndicator.classList.remove("hidden");
    opponentTurnIndicator.classList.add("hidden");
    playerTurnIndicator.innerHTML =
      playerRole === bottomColor
        ? '<span class="w-1.5 h-1.5 rounded-full bg-[#81b64c]"></span> Your Turn'
        : '<span class="w-1.5 h-1.5 rounded-full bg-[#81b64c]"></span> To Move';
  } else {
    playerTurnIndicator.classList.add("hidden");
    opponentTurnIndicator.classList.remove("hidden");
    opponentTurnIndicator.innerHTML =
      playerRole === topColor
        ? '<span class="w-1.5 h-1.5 rounded-full bg-[#81b64c]"></span> Your Turn'
        : latestMeta?.isAI
          ? "Thinking..."
          : "Turn";
  }
};

const recordMoveHistory = (moveObj) => {
  const history = chess.history();
  const lastMoveSan = history[history.length - 1] || `${moveObj.from}-${moveObj.to}`;

  emptyHistory.style.display = "none";

  const isWhiteMove = moveObj?.color ? moveObj.color === "w" : history.length % 2 !== 0;
  const lastRow = moveHistoryBody.lastElementChild;

  if (isWhiteMove) {
    const moveNum = moveHistoryBody.children.length + 1;
    const tr = document.createElement("tr");
    tr.className = "hover:bg-[#202327] text-[#edeae4]";

    const tdNum = document.createElement("td");
    tdNum.className = "font-bold text-[#8c929c] py-1 sm:py-1.5";
    tdNum.textContent = `${moveNum}.`;

    const tdWhite = document.createElement("td");
    tdWhite.className = "move-cell cursor-pointer rounded px-1 font-semibold text-[#edeae4] py-1 sm:py-1.5 transition hover:bg-[#2a2e33]";
    tdWhite.dataset.ply = String(history.length);
    tdWhite.textContent = lastMoveSan;

    const tdBlack = document.createElement("td");
    tdBlack.className = "text-[#8c929c] py-1 sm:py-1.5 px-1";
    tdBlack.dataset.emptyBlack = "1";
    tdBlack.textContent = "...";

    tr.append(tdNum, tdWhite, tdBlack);
    moveHistoryBody.appendChild(tr);
  } else {
    const openBlackCell = lastRow?.querySelector("[data-empty-black='1']");
    if (openBlackCell) {
      delete openBlackCell.dataset.emptyBlack;
      openBlackCell.dataset.ply = String(history.length);
      openBlackCell.textContent = lastMoveSan;
      openBlackCell.className = "move-cell cursor-pointer rounded px-1 font-semibold text-[#edeae4] py-1 sm:py-1.5 transition hover:bg-[#2a2e33]";
    } else {
      const moveNum = moveHistoryBody.children.length + 1;
      const tr = document.createElement("tr");
      tr.className = "hover:bg-[#202327] text-[#edeae4]";

      const tdNum = document.createElement("td");
      tdNum.className = "font-bold text-[#8c929c] py-1 sm:py-1.5";
      tdNum.textContent = `${moveNum}.`;

      const tdWhite = document.createElement("td");
      tdWhite.className = "text-[#8c929c] py-1 sm:py-1.5 px-1";
      tdWhite.textContent = "...";

      const tdBlack = document.createElement("td");
      tdBlack.className = "move-cell cursor-pointer rounded px-1 font-semibold text-[#edeae4] py-1 sm:py-1.5 transition hover:bg-[#2a2e33]";
      tdBlack.dataset.ply = String(history.length);
      tdBlack.textContent = lastMoveSan;

      tr.append(tdNum, tdWhite, tdBlack);
      moveHistoryBody.appendChild(tr);
    }
  }

  syncMoveHistoryUI();
  moveHistoryContainer.scrollTop = moveHistoryContainer.scrollHeight;
};

const resetMoveHistory = () => {
  viewPly = null;
  moveHistoryBody.innerHTML = "";
  emptyHistory.style.display = "block";
  syncMoveHistoryUI();
};

function syncMovesFromServer(meta) {
  if (!Array.isArray(meta?.moves)) return;
  const localHistory = chess.history();
  const inSync =
    localHistory.length === meta.moves.length &&
    localHistory.every((m, idx) => m === meta.moves[idx]);
  if (inSync && chess.fen() === meta.fen) return;

  viewPly = null;
  if (meta.startFen) chess.load(meta.startFen);
  else chess.reset();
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
  tryExecutePremove();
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
      "p-2 rounded bg-[#1b2816] border border-[#6b993f]/50 text-xs font-bold flex items-center gap-2 text-[#edf5e4]";
    statusText.textContent = `Checkmate — ${winner} wins`;
  } else if (chess.isCheck()) {
    statusBanner.className =
      "p-2 rounded bg-[#311719] border border-[#d94f4f]/50 text-xs font-semibold flex items-center gap-2 text-[#fca5a5]";
    statusText.textContent = `Check — ${turnName} under attack`;
  } else if (latestMeta?.state === "waiting" && window.roomId) {
    statusBanner.className =
      "p-2 rounded bg-[#2b2314] border border-[#d4a345]/50 text-xs font-medium flex items-center gap-2 text-[#f7e6bf]";
    statusText.textContent = "Waiting for opponent";
  } else {
    statusBanner.className =
      "p-2 rounded bg-[#202327] border border-[#2a2e33] text-xs font-medium flex items-center gap-2 text-[#edeae4]";
    statusText.textContent = `${turnName} to move`;
  }

  const mobileSub = document.getElementById("mobile-sub-status");
  if (mobileSub) {
    mobileSub.textContent = latestMeta?.opening || statusText.textContent;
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
    document.getElementById("mobile-invite-strip")?.classList.toggle("hidden", !showInvite);
    if (showInvite && autoInviteHandledForRoom !== window.roomId) {
      autoInviteHandledForRoom = window.roomId;
      navigator.clipboard
        ?.writeText(window.location.href)
        .then(() => showToast(`Room ${window.roomId} ready — invite link copied!`, "success"))
        .catch(() => showToast(`Room ${window.roomId} created — share code or Copy Link.`, "info"));
    }
  }

  updatePlayerCards();
  updateCapturedPieces();

  if (latestMeta) {
    whiteStatus.textContent = latestMeta.whiteConnected
      ? latestMeta.white?.displayName || "Connected"
      : "Waiting...";
    whiteStatus.className = latestMeta.whiteConnected
      ? "font-medium text-[#81b64c] mt-0.5 truncate"
      : "font-medium text-[#8c929c] mt-0.5";

    blackStatus.textContent = latestMeta.blackConnected
      ? latestMeta.black?.displayName || "Connected"
      : "Waiting...";
    blackStatus.className = latestMeta.blackConnected
      ? "font-medium text-[#81b64c] mt-0.5 truncate"
      : "font-medium text-[#8c929c] mt-0.5";

    if (latestMeta.isAI) {
      initStockfish(latestMeta.aiDifficulty);
      if (!localAIMode && window.roomId) {
        magnusCoachCard?.classList.remove("hidden");
        document.getElementById("mobile-coach-strip")?.classList.remove("hidden");
        chatCard?.classList.add("hidden");
        schedulePreHumanEval();
      }
    } else if (!localAIMode && window.roomId) {
      magnusCoachCard?.classList.add("hidden");
      document.getElementById("mobile-coach-strip")?.classList.add("hidden");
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
      if (info.aiColor) {
        latestMeta = { ...(latestMeta || {}), isAI: true, aiDifficulty: info.aiDifficulty, aiColor: info.aiColor };
      }
      initStockfish(info.aiDifficulty);
      showToast(`Match started vs Master Ammar · ${getBotMoodName(info.aiDifficulty)}`, "success");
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

  let chatToastTimer = null;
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

    // Mobile unread indicator + brief floating preview pill when sheet is closed
    const sidebar = document.getElementById("game-sidebar");
    const myActiveName = window.__currentUser?.displayName || sessionStorage.getItem("chess_guest_name") || "";
    const isFromOther = !myActiveName || sender !== myActiveName;
    if (isFromOther && sidebar && !sidebar.classList.contains("open") && window.innerWidth < 1024) {
      document.getElementById("mobile-chat-dot")?.classList.remove("hidden");
      const pill = document.getElementById("mobile-chat-toast");
      const pillSender = document.getElementById("mobile-chat-toast-sender");
      const pillText = document.getElementById("mobile-chat-toast-text");
      if (pill && pillSender && pillText) {
        pillSender.textContent = `${sender}:`;
        pillText.textContent = text;
        pill.classList.remove("hidden");
        if (chatToastTimer) clearTimeout(chatToastTimer);
        chatToastTimer = setTimeout(() => pill.classList.add("hidden"), 4200);
      }
    }
  });

  socket.on("gameStatus", (status) => {
    if (localAIMode) return;
    if (typeof status === "string") {
      showToast(status, "info");
      return;
    }

    if (["checkmate", "timeout", "resign"].includes(status.type)) {
      const didHumanWin = !!(playerRole && status.winnerColor === playerRole && !status.aborted);
      const vipWin = didHumanWin && window.__isVip === true;
      playSound(vipWin ? "vipWin" : "end");
      showGameOverOverlay({
        title: `${status.winner} Wins!`,
        subtitle: status.message,
        isCheckmate: status.type === "checkmate",
        eloChange: status.eloChange,
        opening: status.opening,
        gameId: status.gameId,
        vipWin,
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
      stopVipFireworks();
      gameEpoch += 1;
      coachSeq += 1;
      document.getElementById("checkmate-overlay")?.remove();
      drawBanner?.classList.add("hidden");
      showToast(status.message, "info");
      lastMove = null;
      viewPly = null;
      aiThinking = false;
      preHumanEval = null;
      preHumanEvalPromise = null;
      lastRoomHumanTurn = null;
      coachHighlightSquares = null;
      accuracySamples = [];
      coachMoveBadge?.classList.add("hidden");
      document.getElementById("mobile-coach-badge")?.classList.add("hidden");
      if (coachAccuracyBadge) coachAccuracyBadge.textContent = "Acc: --";
      const mobileAccReset = document.getElementById("mobile-coach-acc");
      if (mobileAccReset) mobileAccReset.textContent = "--";
      queuedPremove = null;
      premoveSourceSquare = null;
      clearSelection();
      resetMoveHistory();
      if (latestMeta?.startFen) chess.load(latestMeta.startFen);
      else chess.reset();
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
  stopVipFireworks();
  gameEpoch += 1;
  coachSeq += 1;
  localAIMode = true;

  const sideChoice = practiceSideSelect?.value || "w";
  const resolvedSide = sideChoice === "random" ? (Math.random() < 0.5 ? "w" : "b") : sideChoice;
  const skillVal = Number(practiceSkillSelect?.value) || 20;
  const setupKey = practiceSetupSelect?.value || "standard";
  const setup = PRACTICE_SETUPS[setupKey] || PRACTICE_SETUPS.standard;

  playerRole = resolvedSide === "b" ? "b" : "w";
  isFlipped = playerRole === "b";
  lastMove = null;
  aiThinking = false;
  preHumanEval = null;
  preHumanEvalPromise = null;
  lastCoachState = null;
  lastCoachPayload = null;
  coachHighlightSquares = null;
  queuedPremove = null;
  premoveSourceSquare = null;
  accuracySamples = [];
  stockfishWorker?.postMessage("stop");
  clearSelection();
  resetMoveHistory();
  chess.reset();

  if (setup.fen) {
    chess.load(setup.fen);
    practiceStartFen = setup.fen;
    practiceBasePly = 0;
  } else {
    practiceStartFen = null;
    for (const san of setup.moves || []) {
      const m = chess.move(san);
      if (m) {
        recordMoveHistory(m);
        lastMove = { from: m.from, to: m.to };
      }
    }
    practiceBasePly = chess.history().length;
  }

  const botDisplayName = `Master Ammar · ${getBotMoodName(skillVal)}`;
  latestMeta = {
    isAI: true,
    aiDifficulty: skillVal,
    state: "playing",
    whiteConnected: true,
    blackConnected: true,
    white: { displayName: playerRole === "w" ? "You" : botDisplayName },
    black: { displayName: playerRole === "b" ? "You" : botDisplayName },
    opening: setupKey !== "standard" ? setup.label : null,
    timeControlSeconds: 0,
  };
  if (practiceAILabel) practiceAILabel.textContent = "On";
  btnPracticeAI?.classList.add("bg-[#6b993f]", "text-white", "border-[#81b64c]");
  btnPracticeAI?.classList.remove("bg-[#2b2314]", "text-[#f7e6bf]", "border-[#d4a345]/50");
  const mobileAmmarLabel = document.getElementById("mobile-ammar-label");
  if (mobileAmmarLabel) mobileAmmarLabel.textContent = "Ammar ON";
  magnusCoachCard?.classList.remove("hidden");
  practiceVarietyCard?.classList.remove("hidden");
  document.getElementById("mobile-coach-strip")?.classList.remove("hidden");
  quickTipsCard?.classList.add("hidden");
  coachMoveBadge?.classList.add("hidden");
  document.getElementById("mobile-coach-badge")?.classList.add("hidden");
  if (coachAccuracyBadge) coachAccuracyBadge.textContent = "Acc: --";
  const mobileAcc = document.getElementById("mobile-coach-acc");
  if (mobileAcc) mobileAcc.textContent = "--";
  syncCoachLanguageUI();
  setCoachText(getCoachCopy().welcome);
  initStockfish(skillVal);
  renderBoard();
  updateGameUI();

  if (chess.turn() !== playerRole && !chess.isGameOver()) {
    triggerLocalAIFirstMove(gameEpoch);
    showToast(`${setup.label} · Master Ammar to move`, "info");
  } else {
    schedulePreHumanEval();
    showToast(
      setupKey === "standard"
        ? `Master Ammar (${getBotMoodName(skillVal)}) active. Your move as ${playerRole === "w" ? "White" : "Black"}.`
        : `${setup.label} · Your move as ${playerRole === "w" ? "White" : "Black"}.`,
      "success"
    );
  }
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
  if (!localAIMode) return;
  if (aiThinking) {
    showToast("Wait a moment — Master Ammar is thinking.", "info");
    return;
  }
  gameEpoch += 1;
  coachSeq += 1;
  const pliesSinceStart = chess.history().length - practiceBasePly;
  if (pliesSinceStart < 1) {
    showToast("Play a move first before retrying.", "info");
    return;
  }
  // Undo back to student's previous turn without undoing the preset opening
  if (chess.turn() === playerRole && pliesSinceStart >= 2) {
    chess.undo();
    chess.undo();
  } else if (chess.turn() !== playerRole) {
    chess.undo();
  } else {
    showToast("Play a move first before retrying.", "info");
    return;
  }
  coachHighlightSquares = null;
  lastCoachState = null;

  if (accuracySamples.length > 0) accuracySamples.pop();
  if (coachAccuracyBadge) {
    if (accuracySamples.length === 0) {
      coachAccuracyBadge.textContent = "Acc: --";
      coachMoveBadge?.classList.add("hidden");
      document.getElementById("mobile-coach-badge")?.classList.add("hidden");
      const mobileAcc = document.getElementById("mobile-coach-acc");
      if (mobileAcc) mobileAcc.textContent = "--";
    } else {
      const avg = Math.round(accuracySamples.reduce((a, b) => a + b, 0) / accuracySamples.length);
      coachAccuracyBadge.textContent = `Acc: ${avg}%`;
      const mobileAcc = document.getElementById("mobile-coach-acc");
      if (mobileAcc) mobileAcc.textContent = `${avg}%`;
    }
  }

  clearSelection();
  resetMoveHistory();
  const remaining = chess.history();
  if (practiceStartFen) chess.load(practiceStartFen);
  else chess.reset();
  let prevMove = null;
  for (const san of remaining) {
    const m = chess.move(san);
    if (m) {
      recordMoveHistory(m);
      prevMove = { from: m.from, to: m.to };
    }
  }
  lastMove = prevMove;
  lastCoachPayload = null;
  renderBoard();
  updateGameUI();
  schedulePreHumanEval();
  setCoachText(getCoachCopy().retry);
});

practiceSetupSelect?.addEventListener("change", () => {
  if (localAIMode) startLocalAIMatch();
});

practiceSideSelect?.addEventListener("change", () => {
  if (localAIMode) startLocalAIMatch();
});

practiceSkillSelect?.addEventListener("change", () => {
  const skillVal = Number(practiceSkillSelect.value) || 20;
  if (latestMeta) {
    latestMeta.aiDifficulty = skillVal;
    const botName = `Master Ammar · ${getBotMoodName(skillVal)}`;
    if (latestMeta.white && latestMeta.white.displayName !== "You") latestMeta.white.displayName = botName;
    if (latestMeta.black && latestMeta.black.displayName !== "You") latestMeta.black.displayName = botName;
    updatePlayerCards();
  }
  initStockfish(skillVal);
  showToast(`Ammar mode: ${getBotMoodName(skillVal)}.`, "info");
});

btnSurpriseSetup?.addEventListener("click", () => {
  if (!practiceSetupSelect) return;
  const nonStandard = Object.keys(PRACTICE_SETUPS).filter((k) => k !== "standard" && k !== practiceSetupSelect.value);
  const pick = nonStandard[Math.floor(Math.random() * nonStandard.length)] || "najdorf";
  practiceSetupSelect.value = pick;
  startLocalAIMatch();
});

document.querySelectorAll("[data-coach-lang]").forEach((btn) => {
  btn.addEventListener("click", () => {
    setCoachLanguage(btn.dataset.coachLang);
  });
});

document.querySelectorAll("[data-cycle-coach-lang]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const idx = COACH_LANG_ORDER.indexOf(coachLanguage);
    const next = COACH_LANG_ORDER[(idx + 1) % COACH_LANG_ORDER.length];
    setCoachLanguage(next);
  });
});

syncCoachLanguageUI();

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
    gameEpoch += 1;
    coachSeq += 1;
    localAIMode = false;
    aiThinking = false;
    coachHighlightSquares = null;
    lastCoachPayload = null;
    queuedPremove = null;
    premoveSourceSquare = null;
    stockfishWorker?.postMessage("stop");
    playerRole = onlineRoleBackup;
    isFlipped = playerRole === "b";
    lastMove = null;
    clearSelection();
    resetMoveHistory();
    chess.reset();
    latestMeta = null;
    if (practiceAILabel) practiceAILabel.textContent = "Ammar";
    btnPracticeAI?.classList.remove("bg-[#6b993f]", "text-white", "border-[#81b64c]");
    btnPracticeAI?.classList.add("bg-[#2b2314]", "text-[#f7e6bf]", "border-[#d4a345]/50");
    const mobileAmmarLabel = document.getElementById("mobile-ammar-label");
    if (mobileAmmarLabel) mobileAmmarLabel.textContent = "Ammar";
    magnusCoachCard?.classList.add("hidden");
    practiceVarietyCard?.classList.add("hidden");
    document.getElementById("mobile-coach-strip")?.classList.add("hidden");
    quickTipsCard?.classList.remove("hidden");
    if (socket) {
      socket.emit("joinRoom", { roomId: null });
    } else {
      connectSocket();
    }
    renderBoard();
    updateGameUI();
    showToast("Switched to open 2-player practice room.", "info");
  }
});

// 2-tap inline confirmation helper (no native confirm dialogs)
let resetArmedUntil = 0;
btnReset?.addEventListener("click", () => {
  if (localAIMode) {
    startLocalAIMatch();
    return;
  }
  const now = Date.now();
  if (now > resetArmedUntil) {
    resetArmedUntil = now + 3000;
    btnReset.textContent = "Confirm?";
    showToast("Tap New again to restart the game.", "warning");
    setTimeout(() => {
      if (Date.now() > resetArmedUntil - 50) btnReset.textContent = "New";
    }, 3050);
    return;
  }
  resetArmedUntil = 0;
  btnReset.textContent = "New";
  socket?.emit("resetGame");
});

let resignArmedUntil = 0;
btnResign?.addEventListener("click", () => {
  if (!playerRole) return;
  const now = Date.now();
  const mobileLabel = document.getElementById("mobile-resign-label");
  if (now > resignArmedUntil) {
    resignArmedUntil = now + 3000;
    btnResign.textContent = "Confirm?";
    if (mobileLabel) mobileLabel.textContent = "Confirm?";
    showToast("Tap Resign again to confirm.", "warning");
    setTimeout(() => {
      if (Date.now() > resignArmedUntil - 50) {
        btnResign.textContent = "Resign";
        if (mobileLabel) mobileLabel.textContent = "Resign";
      }
    }, 3050);
    return;
  }
  resignArmedUntil = 0;
  btnResign.textContent = "Resign";
  if (mobileLabel) mobileLabel.textContent = "Resign";
  socket?.emit("resign");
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
    showToast("Invite link copied.", "success");
  } catch {
    showToast(`Share link: ${window.location.href}`, "info");
  }
});

const SOUND_SVG_ON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const SOUND_SVG_OFF = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';

const applySoundUIState = () => {
  localStorage.setItem("soundEnabled", soundEnabled ? "true" : "false");
  if (soundIcon) soundIcon.innerHTML = soundEnabled ? SOUND_SVG_ON : SOUND_SVG_OFF;
  document.querySelectorAll(".sound-svg-on").forEach((el) => el.classList.toggle("hidden", !soundEnabled));
  document.querySelectorAll(".sound-svg-off").forEach((el) => el.classList.toggle("hidden", soundEnabled));
};

btnSoundToggle?.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  applySoundUIState();
  showToast(soundEnabled ? "Sound on" : "Sound muted", "info");
});

boardElement?.addEventListener("contextmenu", (e) => {
  if (queuedPremove || premoveSourceSquare) {
    e.preventDefault();
    clearPremove();
  }
});

// Mobile Drawer / Bottom Sheet & Proxy Action Dock Wiring
(function initMobileSheetControls() {
  const sidebar = document.getElementById("game-sidebar");
  const backdrop = document.getElementById("mobile-aside-backdrop");
  const btnClose = document.getElementById("btn-close-sheet");

  const setSheetOpen = (open) => {
    sidebar?.classList.toggle("open", open);
    backdrop?.classList.toggle("open", open);
    if (open) {
      document.getElementById("mobile-chat-dot")?.classList.add("hidden");
      document.getElementById("mobile-chat-toast")?.classList.add("hidden");
    }
  };

  document.querySelectorAll("[data-open-sheet]").forEach((el) => {
    el.addEventListener("click", () => setSheetOpen(true));
  });
  btnClose?.addEventListener("click", () => setSheetOpen(false));
  backdrop?.addEventListener("click", () => setSheetOpen(false));

  document.querySelectorAll("[data-proxy-click]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.proxyClick;
      if (targetId) document.getElementById(targetId)?.click();
    });
  });
})();

boardThemeSelect?.addEventListener("change", (e) => applyBoardTheme(e.target.value));
pieceSetSelect?.addEventListener("change", (e) => applyPieceSet(e.target.value));
animSpeedSelect?.addEventListener("change", (e) => applyAnimSpeed(e.target.value));

moveHistoryBody?.addEventListener("click", (e) => {
  const cell = e.target.closest("[data-ply]");
  if (!cell) return;
  const ply = Number(cell.dataset.ply);
  if (!Number.isFinite(ply)) return;
  setViewPly(ply);
});

btnPlyPrev?.addEventListener("click", () => stepHistory(-1));
btnPlyNext?.addEventListener("click", () => stepHistory(1));
btnPlyLive?.addEventListener("click", () => setViewPly(null));

// Keyboard shortcuts (F: flip board, M: mute sound, Escape: clear selection/live, Arrows: scrub history)
window.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

  if (e.key === "ArrowLeft") {
    if (chess.history().length > 0) {
      e.preventDefault();
      stepHistory(-1);
    }
  } else if (e.key === "ArrowRight") {
    if (chess.history().length > 0) {
      e.preventDefault();
      stepHistory(1);
    }
  } else if (e.key === "f" || e.key === "F") {
    btnFlip?.click();
  } else if (e.key === "m" || e.key === "M") {
    btnSoundToggle?.click();
  } else if (e.key === "Escape") {
    if (pendingPromotion) {
      cancelPromotionModal();
    } else if (isViewingHistoryActive()) {
      setViewPly(null);
    } else {
      queuedPremove = null;
      premoveSourceSquare = null;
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

// Initialize visuals & saved preferences immediately
applyBoardTheme(currentTheme);
applyPieceSet(currentPieceSet);
applyAnimSpeed(currentAnimSpeed);
applySoundUIState();
renderBoard();
updateGameUI();

// Connect Socket.IO on match rooms (supports Google auth + casual guest invites); /play defaults to solo Master Ammar
function connectSocket({ token = window.__firebaseToken || null, guestName = null } = {}) {
  if (socket) return;
  const savedGuest = guestName || sessionStorage.getItem("chess_guest_name") || "Guest";
  socket = io({
    auth: {
      token,
      guestName: token ? null : savedGuest,
    },
  });
  attachSocketListeners();
}

function promptGuestThenConnect() {
  const savedGuest = sessionStorage.getItem("chess_guest_name");
  if (savedGuest) {
    connectSocket({ token: null, guestName: savedGuest });
    return;
  }
  const modal = document.getElementById("guest-join-modal");
  const input = document.getElementById("guest-name-input");
  const btn = document.getElementById("btn-guest-enter");
  if (!modal || !input || !btn) {
    connectSocket({ token: null, guestName: "Guest" });
    return;
  }
  modal.classList.remove("hidden");
  input.focus();

  const submitGuest = () => {
    const clean = input.value.trim().slice(0, 28) || "Guest";
    sessionStorage.setItem("chess_guest_name", clean);
    modal.classList.add("hidden");
    connectSocket({ token: null, guestName: clean });
  };

  btn.addEventListener("click", submitGuest, { once: true });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitGuest();
  });
}

if (window.roomId) {
  if (window.__firebaseToken) {
    connectSocket({ token: window.__firebaseToken });
  } else {
    window.addEventListener(
      "authReady",
      () => {
        document.getElementById("guest-join-modal")?.classList.add("hidden");
        connectSocket({ token: window.__firebaseToken });
      },
      { once: true }
    );
    window.addEventListener("authSignedOut", promptGuestThenConnect, { once: true });
  }
} else {
  startLocalAIMatch();
}
