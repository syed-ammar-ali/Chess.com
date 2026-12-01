import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import { animate, spring } from "https://cdn.jsdelivr.net/npm/animejs@4.5.0/dist/bundles/anime.esm.min.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { playChessSound, unlockAudioOnGesture } from "/Javascripts/chessAudio.js";

unlockAudioOnGesture();

const boardEl = document.getElementById("review-board");
const movesBody = document.getElementById("review-moves-body");
const stepLabel = document.getElementById("review-step-label");
const btnAutoplay = document.getElementById("btn-autoplay");
const btnToggleAnalysis = document.getElementById("btn-toggle-analysis");
const bestMoveReadout = document.getElementById("best-move-readout");
const evalBarWhite = document.getElementById("eval-bar-white");
const evalScoreLabel = document.getElementById("eval-score-label");

let gameData = null;
let positions = []; // [{ fen, lastMove, soundKind }]
let currentStep = 0;
let isFlipped = false;
let autoplayTimer = null;
let pieceElements = [];
let initialized = false;

// Engine evaluation state
let analysisEnabled = false;
let sfWorker = null;
let sfReady = false;
let evalRequestId = 0;
let activeEvalStep = -1;
let activeEvalId = 0;
let bestMoveSquares = null; // { from, to }

const pieceSet = localStorage.getItem("pieceSet") || "cburnett";
const savedTheme = localStorage.getItem("boardTheme") || "classic";
if (savedTheme !== "classic") document.body.classList.add(`theme-${savedTheme}`);

const getPieceSVG = (type, color) =>
  `https://lichess1.org/assets/piece/${pieceSet}/${color === "w" ? "w" : "b"}${type.toUpperCase()}.svg`;

function initBoard() {
  boardEl.innerHTML = "";
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = document.createElement("div");
      sq.classList.add("square", (r + c) % 2 === 0 ? "light" : "dark");
      boardEl.appendChild(sq);
    }
  }
}

function updateSquares(lastMove, checkSquare = null) {
  boardEl.querySelectorAll(".square").forEach((sq, idx) => {
    const r = Math.floor(idx / 8);
    const c = idx % 8;
    const fileChar = isFlipped ? String.fromCharCode(104 - c) : String.fromCharCode(97 + c);
    const rankNum = isFlipped ? 1 + r : 8 - r;
    const notation = `${fileChar}${rankNum}`;
    sq.dataset.square = notation;
    sq.classList.toggle("last-move", !!(lastMove && (lastMove.from === notation || lastMove.to === notation)));
    sq.classList.toggle("in-check", checkSquare === notation);
    sq.classList.toggle("best-move-from", !!(bestMoveSquares && bestMoveSquares.from === notation));
    sq.classList.toggle("best-move-to", !!(bestMoveSquares && bestMoveSquares.to === notation));
  });
}

function ensureStockfish() {
  if (sfWorker || typeof Worker === "undefined") return;
  sfWorker = new Worker("/Javascripts/vendor/stockfish.js");
  sfWorker.onmessage = (e) => {
    const line = typeof e.data === "string" ? e.data : "";
    if (line === "uciok" || line === "readyok") {
      sfReady = true;
      evaluateCurrentPosition();
      return;
    }
    if (!analysisEnabled || activeEvalStep !== currentStep || activeEvalId !== evalRequestId || !positions[currentStep]) {
      return;
    }

    const turn = new Chess(positions[currentStep].fen).turn();
    const flipSign = turn === "w" ? 1 : -1;

    if (line.includes(" score cp ")) {
      const m = line.match(/score cp (-?\d+)/);
      if (m) {
        const pawns = (parseInt(m[1], 10) / 100) * flipSign;
        const pct = Math.max(5, Math.min(95, 50 + pawns * 6.5));
        evalBarWhite.style.height = `${pct}%`;
        evalScoreLabel.textContent = `${pawns >= 0 ? "+" : ""}${pawns.toFixed(1)}`;
      }
    } else if (line.includes(" score mate ")) {
      const m = line.match(/score mate (-?\d+)/);
      if (m) {
        const mateIn = parseInt(m[1], 10) * flipSign;
        evalBarWhite.style.height = mateIn > 0 ? "100%" : "0%";
        evalScoreLabel.textContent = `M${Math.abs(mateIn)}`;
      }
    }

    if (line.startsWith("bestmove")) {
      const uci = line.split(" ")[1];
      if (uci && uci !== "(none)") {
        bestMoveSquares = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
        const snap = positions[currentStep];
        updateSquares(snap.lastMove, snap.checkSquare);
        bestMoveReadout.textContent = `Best: ${uci.slice(0, 2)} -> ${uci.slice(2, 4)}`;
      }
    }
  };
  sfWorker.postMessage("uci");
  sfWorker.postMessage("isready");
}

function evaluateCurrentPosition() {
  if (!analysisEnabled || !sfWorker || !sfReady || !positions[currentStep]) return;
  bestMoveSquares = null;
  evalRequestId += 1;
  activeEvalId = evalRequestId;
  activeEvalStep = currentStep;
  bestMoveReadout.textContent = "Calculating...";
  sfWorker.postMessage("stop");
  sfWorker.postMessage(`position fen ${positions[currentStep].fen}`);
  sfWorker.postMessage("go depth 12");
}

function renderStep(stepIndex, silent = false) {
  if (!positions.length) return;
  currentStep = Math.max(0, Math.min(positions.length - 1, stepIndex));
  if (!initialized) {
    initBoard();
    initialized = true;
  }

  bestMoveSquares = null;
  const snap = positions[currentStep];
  const chess = new Chess(snap.fen);
  updateSquares(snap.lastMove, snap.checkSquare);

  if (!silent && currentStep > 0) {
    playChessSound(snap.soundKind || "move");
  }

  const newPieces = [];
  chess.board().forEach((row, ri) => {
    row.forEach((p, ci) => {
      if (p) newPieces.push({ ...p, square: `${String.fromCharCode(97 + ci)}${8 - ri}` });
    });
  });

  const matched = new Set();
  // Pass 1: exact square, type, color
  newPieces.forEach((np) => {
    const dom = pieceElements.find(
      (d) => !matched.has(d) && d.dataset.square === np.square && d.dataset.type === np.type && d.dataset.color === np.color
    );
    if (dom) { np.element = dom; matched.add(dom); }
  });
  // Pass 2: moved same type & color
  newPieces.forEach((np) => {
    if (!np.element) {
      const dom = pieceElements.find((d) => !matched.has(d) && d.dataset.type === np.type && d.dataset.color === np.color);
      if (dom) { np.element = dom; matched.add(dom); dom.dataset.square = np.square; }
    }
  });
  // Pass 3: promoted/demoted piece transformation across forward/backward steps
  newPieces.forEach((np) => {
    if (!np.element) {
      const dom = pieceElements.find((d) => !matched.has(d) && d.dataset.color === np.color);
      if (dom) {
        np.element = dom;
        matched.add(dom);
        dom.dataset.square = np.square;
        dom.dataset.type = np.type;
        dom.style.backgroundImage = `url('${getPieceSVG(np.type, np.color)}')`;
      }
    }
  });

  pieceElements.forEach((d) => {
    if (!matched.has(d)) d.remove();
  });

  pieceElements = [];
  newPieces.forEach((np) => {
    const fileCode = np.square.charCodeAt(0);
    const rankNum = parseInt(np.square[1], 10);
    const c = isFlipped ? 104 - fileCode : fileCode - 97;
    const r = isFlipped ? rankNum - 1 : 8 - rankNum;
    const left = `${c * 12.5}%`;
    const top = `${r * 12.5}%`;

    if (!np.element) {
      const el = document.createElement("div");
      el.className = "piece";
      el.dataset.square = np.square;
      el.dataset.type = np.type;
      el.dataset.color = np.color;
      el.style.left = left;
      el.style.top = top;
      el.style.backgroundImage = `url('${getPieceSVG(np.type, np.color)}')`;
      boardEl.appendChild(el);
      np.element = el;
    } else if (np.element.style.left !== left || np.element.style.top !== top) {
      animate(np.element, {
        left,
        top,
        duration: 180,
        ease: spring({ bounce: 0.22, duration: 180 }),
      });
    }
    pieceElements.push(np.element);
  });

  stepLabel.textContent = `${currentStep} / ${positions.length - 1}`;
  const mobileStep = document.getElementById("review-step-mobile");
  if (mobileStep) mobileStep.textContent = `Move ${currentStep} / ${positions.length - 1}`;
  document.querySelectorAll("[data-move-idx]").forEach((el) => {
    const active = Number(el.dataset.moveIdx) === currentStep;
    el.classList.toggle("bg-[#1b2816]", active);
    el.classList.toggle("text-[#edf5e4]", active);
  });

  if (analysisEnabled) evaluateCurrentPosition();
}

function renderMoveTable(moves) {
  movesBody.innerHTML = "";
  for (let i = 0; i < moves.length; i += 2) {
    const tr = document.createElement("tr");
    const moveNum = Math.floor(i / 2) + 1;

    const numTd = document.createElement("td");
    numTd.className = "w-10 text-[#8c929c] font-bold py-0.5";
    numTd.textContent = `${moveNum}.`;

    const wTd = document.createElement("td");
    wTd.className = "py-0.5";
    const wBtn = document.createElement("button");
    wBtn.dataset.moveIdx = String(i + 1);
    wBtn.className = "px-2 py-1 rounded hover:bg-[#202327] text-left w-full font-semibold cursor-pointer";
    wBtn.textContent = moves[i];
    wBtn.addEventListener("click", () => {
      stopAutoplay();
      renderStep(i + 1);
    });
    wTd.appendChild(wBtn);

    const bTd = document.createElement("td");
    bTd.className = "py-0.5";
    if (moves[i + 1]) {
      const bBtn = document.createElement("button");
      bBtn.dataset.moveIdx = String(i + 2);
      bBtn.className = "px-2 py-1 rounded hover:bg-[#202327] text-left w-full font-semibold cursor-pointer";
      bBtn.textContent = moves[i + 1];
      bBtn.addEventListener("click", () => {
        stopAutoplay();
        renderStep(i + 2);
      });
      bTd.appendChild(bBtn);
    }

    tr.appendChild(numTd);
    tr.appendChild(wTd);
    tr.appendChild(bTd);
    movesBody.appendChild(tr);
  }
}

function stopAutoplay() {
  if (autoplayTimer) {
    clearInterval(autoplayTimer);
    autoplayTimer = null;
  }
  btnAutoplay.textContent = "Play";
}

function toggleAutoplay() {
  if (autoplayTimer) {
    stopAutoplay();
    return;
  }
  if (currentStep >= positions.length - 1) renderStep(0, true);
  btnAutoplay.textContent = "Pause";
  autoplayTimer = setInterval(() => {
    if (currentStep >= positions.length - 1) {
      stopAutoplay();
      return;
    }
    renderStep(currentStep + 1);
  }, 650);
}

btnToggleAnalysis?.addEventListener("click", () => {
  analysisEnabled = !analysisEnabled;
  if (analysisEnabled) {
    btnToggleAnalysis.textContent = "Disable Eval";
    ensureStockfish();
    evaluateCurrentPosition();
  } else {
    btnToggleAnalysis.textContent = "Enable Eval";
    bestMoveReadout.textContent = "Analysis off";
    bestMoveSquares = null;
    sfWorker?.postMessage("stop");
    if (positions[currentStep]) {
      const snap = positions[currentStep];
      updateSquares(snap.lastMove, snap.checkSquare);
    }
  }
});

function findCheckSquare(chess) {
  if (!chess.isCheck()) return null;
  const checkedTurn = chess.turn();
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type === "k" && p.color === checkedTurn) {
        return `${String.fromCharCode(97 + c)}${8 - r}`;
      }
    }
  }
  return null;
}

window.addEventListener("authReady", async () => {
  try {
    const snap = await getDoc(doc(window.firebaseDb, "games", window.reviewGameId));
    if (!snap.exists()) {
      document.getElementById("review-result-badge").textContent = "Game not found";
      return;
    }
    gameData = snap.data();

    document.getElementById("review-white-name").textContent = `${gameData.white?.displayName || "White"} (${gameData.white?.rating || 1200})`;
    document.getElementById("review-black-name").textContent = `${gameData.black?.displayName || "Black"} (${gameData.black?.rating || 1200})`;
    document.getElementById("review-result-badge").textContent = `${(gameData.result || "").toUpperCase()} (${gameData.resultReason || ""})`;
    document.getElementById("review-opening").textContent = gameData.opening || "";
    document.getElementById("review-meta-sub").textContent = `${gameData.moves?.length || 0} moves`;

    const replayChess = new Chess();
    positions = [{ fen: replayChess.fen(), lastMove: null, checkSquare: null, soundKind: "move" }];
    for (const san of gameData.moves || []) {
      let m = null;
      try {
        m = replayChess.move(san);
      } catch {
        m = null;
      }
      if (!m) break;
      const soundKind = replayChess.isCheck()
        ? "check"
        : m.flags?.includes("k") || m.flags?.includes("q")
          ? "castle"
          : m.captured
            ? "capture"
            : "move";
      positions.push({
        fen: replayChess.fen(),
        lastMove: { from: m.from, to: m.to },
        checkSquare: findCheckSquare(replayChess),
        soundKind,
      });
    }

    renderMoveTable(gameData.moves || []);
    renderStep(0, true);
  } catch (err) {
    console.error("[Review] Error loading game:", err);
  }
});

document.getElementById("btn-first")?.addEventListener("click", () => { stopAutoplay(); renderStep(0, true); });
document.getElementById("btn-prev")?.addEventListener("click", () => { stopAutoplay(); renderStep(currentStep - 1, true); });
document.getElementById("btn-next")?.addEventListener("click", () => { stopAutoplay(); renderStep(currentStep + 1); });
document.getElementById("btn-last")?.addEventListener("click", () => { stopAutoplay(); renderStep(positions.length - 1, true); });
document.getElementById("btn-autoplay")?.addEventListener("click", toggleAutoplay);
document.getElementById("btn-review-flip")?.addEventListener("click", () => {
  isFlipped = !isFlipped;
  renderStep(currentStep, true);
});

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") { stopAutoplay(); renderStep(currentStep - 1, true); }
  if (e.key === "ArrowRight") { stopAutoplay(); renderStep(currentStep + 1); }
  if (e.key === " ") { e.preventDefault(); toggleAutoplay(); }
});
