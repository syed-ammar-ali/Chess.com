import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";

// Normalized 4-field FEN key -> weighted SAN candidate moves (Magnus Carlsen repertoire)
const MAGNUS_BOOK = {
  // Start position (if Magnus plays White)
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -": [
    { san: "e4", w: 40 },
    { san: "d4", w: 35 },
    { san: "c4", w: 25 },
  ],
  // Responses to 1. e4
  "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -": [
    { san: "c5", w: 45 },
    { san: "e5", w: 40 },
    { san: "c6", w: 15 },
  ],
  // Responses to 1. d4
  "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -": [
    { san: "Nf6", w: 60 },
    { san: "d5", w: 40 },
  ],
  // Responses to 1. c4
  "rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq -": [
    { san: "e5", w: 55 },
    { san: "Nf6", w: 45 },
  ],
  // 1. e4 e5 2. Nf3
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -": [
    { san: "Nc6", w: 75 },
    { san: "Nf6", w: 25 },
  ],
  // Ruy Lopez: 1. e4 e5 2. Nf3 Nc6 3. Bb5
  "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -": [
    { san: "a6", w: 65 },
    { san: "Nf6", w: 35 },
  ],
  // Italian: 1. e4 e5 2. Nf3 Nc6 3. Bc4
  "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -": [
    { san: "Bc5", w: 55 },
    { san: "Nf6", w: 45 },
  ],
  // Open Sicilian: 1. e4 c5 2. Nf3
  "rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -": [
    { san: "Nc6", w: 50 },
    { san: "d6", w: 35 },
    { san: "e6", w: 15 },
  ],
  // Queen's Gambit: 1. d4 d5 2. c4
  "rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -": [
    { san: "e6", w: 55 },
    { san: "c6", w: 45 },
  ],
  // Indian: 1. d4 Nf6 2. c4
  "rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -": [
    { san: "e6", w: 55 },
    { san: "g6", w: 30 },
    { san: "c5", w: 15 },
  ],
};

function epdKey(fen) {
  return fen.split(" ").slice(0, 4).join(" ");
}

export function pickMagnusBookMove(fen) {
  const entries = MAGNUS_BOOK[epdKey(fen)];
  if (!entries?.length) return null;

  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  const validEntries = entries.filter((e) => legal.some((m) => m.san === e.san));
  if (!validEntries.length) return null;

  const total = validEntries.reduce((acc, e) => acc + e.w, 0);
  let roll = Math.random() * total;
  for (const e of validEntries) {
    roll -= e.w;
    if (roll <= 0) {
      const m = legal.find((lm) => lm.san === e.san);
      return { from: m.from, to: m.to, promotion: m.promotion, san: m.san, isBook: true };
    }
  }
  const fallback = legal.find((lm) => lm.san === validEntries[0].san);
  return fallback ? { from: fallback.from, to: fallback.to, promotion: fallback.promotion, san: fallback.san, isBook: true } : null;
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CENTER_SQUARES = new Set(["d4", "d5", "e4", "e5", "c4", "c5"]);

function countMaterialAndPieces(chess) {
  let whiteMat = 0;
  let blackMat = 0;
  let totalPieces = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      totalPieces++;
      if (sq.color === "w") whiteMat += PIECE_VALUES[sq.type] || 0;
      else blackMat += PIECE_VALUES[sq.type] || 0;
    }
  }
  return { whiteMat, blackMat, totalPieces };
}

/**
 * Picks the most Magnus-like move among Stockfish MultiPV candidates without blundering.
 * candidates: [{ uci, cp, mate }] (cp from side-to-move perspective).
 */
export function selectMagnusMove(fen, candidates) {
  if (!candidates?.length) return null;

  // Normalize score so mate > cp
  const scoreValue = (c) => {
    if (typeof c.mate === "number") {
      return c.mate > 0 ? 10000 - c.mate * 10 : -10000 - c.mate * 10;
    }
    return c.cp ?? 0;
  };

  const sorted = [...candidates].sort((a, b) => scoreValue(b) - scoreValue(a));
  const best = sorted[0];
  const bestScore = scoreValue(best);

  // If forced mate or clearly superior move (>25 cp gap), play PV1 ruthlessly
  if (typeof best.mate === "number" && best.mate > 0) {
    return uciToMoveObj(best.uci, fen);
  }

  const nearBest = sorted.filter((c) => bestScore - scoreValue(c) <= 25);
  const chess = new Chess(fen);
  const { whiteMat, blackMat, totalPieces } = countMaterialAndPieces(chess);
  const turn = chess.turn();
  const matLead = turn === "b" ? blackMat - whiteMat : whiteMat - blackMat;
  const moveNum = chess.moveNumber();

  let chosen = nearBest[0];
  let topHeuristic = -Infinity;

  for (const cand of nearBest) {
    const sim = new Chess(fen);
    const moveObj = uciToMoveObj(cand.uci, fen);
    if (!moveObj) continue;

    let res = null;
    try {
      res = sim.move(moveObj);
    } catch {
      continue;
    }

    let styleScore = scoreValue(cand) * 0.4;

    // 1. Avoid early sterile Queen trades in balanced middlegames
    if (res.captured === "q" && moveNum < 22 && matLead < 2) {
      styleScore -= 18;
    }

    // 2. Castle early for practical safety
    if (res.flags?.includes("k") || res.flags?.includes("q")) {
      styleScore += 14;
    }

    // 3. Central presence & minor piece activity in opening/middlegame
    if (CENTER_SQUARES.has(res.to)) styleScore += 9;
    if (moveNum <= 14 && (res.piece === "n" || res.piece === "b") && (res.from[1] === "8" || res.from[1] === "1")) {
      styleScore += 8;
    }

    // 4. Endgame king activation
    if (totalPieces <= 12 && res.piece === "k") {
      const fileDist = Math.abs(res.to.charCodeAt(0) - 100.5); // distance from d/e files
      const rankDist = Math.abs(parseInt(res.to[1], 10) - 4.5);
      styleScore += (7 - (fileDist + rankDist)) * 2.5;
    }

    // 5. Tiny natural variation
    styleScore += Math.random() * 3;

    if (styleScore > topHeuristic) {
      topHeuristic = styleScore;
      chosen = cand;
    }
  }

  return uciToMoveObj(chosen.uci, fen);
}

export function uciToMoveObj(uci, fen) {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promotion = uci[4] || undefined;
  let san = `${from}-${to}`;
  if (fen) {
    try {
      const c = new Chess(fen);
      const m = c.move({ from, to, promotion });
      if (m) san = m.san;
    } catch {
      // keep coordinate fallback
    }
  }
  return { from, to, promotion, san };
}

export function uciToSan(uci, fen) {
  return uciToMoveObj(uci, fen)?.san || uci;
}

/**
 * Classifies human move given Stockfish scores from the side-to-move perspective:
 * preEval: { cp, mate } before human moved (from human's perspective)
 * postEval: { cp, mate } after human moved (from Magnus's perspective)
 */
export function gradeHumanMove(preEval, postEval, humanUci = null) {
  if (!preEval || !postEval) {
    return { classification: "Good", cpLoss: 0, evalText: "0.0" };
  }

  // Format human-centric eval text after human move (invert Magnus's perspective)
  let evalText = "0.0";
  if (typeof postEval.mate === "number") {
    const humanMate = -postEval.mate;
    evalText = humanMate > 0 ? `Mate in ${humanMate}` : `Mated in ${Math.abs(humanMate)}`;
  } else if (typeof postEval.cp === "number") {
    const pawns = -postEval.cp / 100;
    evalText = `${pawns >= 0 ? "+" : ""}${pawns.toFixed(1)}`;
  }

  // Standard first-move book openings (1. e4, 1. d4, 1. c4, 1. Nf3) are never inaccuracies
  const fenMoveNum = parseInt(preEval.fen?.split(" ")[5] || "1", 10);
  if (fenMoveNum === 1 && ["e2e4", "d2d4", "c2c4", "g1f3"].includes(humanUci)) {
    return {
      classification: humanUci === preEval.bestUci ? "Best" : "Good",
      cpLoss: Math.min(18, Math.max(0, Math.round((preEval.cp ?? 0) + (postEval.cp ?? 0)))),
      evalText,
    };
  }

  // Playing the engine's #1 choice is always Best (avoids shallow depth horizon noise)
  if (humanUci && preEval.bestUci && humanUci === preEval.bestUci) {
    return { classification: "Best", cpLoss: 0, evalText };
  }

  let cpLoss = 0;

  if (typeof postEval.mate === "number" && postEval.mate > 0) {
    // Opponent (Magnus) now has a forced mate!
    cpLoss = 999;
  } else if (typeof postEval.mate === "number" && postEval.mate < 0) {
    // Human has a forced mate!
    cpLoss = 0;
  } else if (typeof preEval.mate === "number" && preEval.mate > 0) {
    // Human missed a forced mate
    cpLoss = 500;
  } else {
    const beforeCp = preEval.cp ?? 0;
    const afterCpForHuman = -(postEval.cp ?? 0);
    cpLoss = Math.max(0, Math.round(beforeCp - afterCpForHuman));
  }

  // Thresholds calibrated for Stockfish Contempt=24
  let classification = "Good";
  if (cpLoss <= 18) classification = "Best";
  else if (cpLoss <= 65) classification = "Good";
  else if (cpLoss <= 130) classification = "Inaccuracy";
  else if (cpLoss <= 250) classification = "Mistake";
  else classification = "Blunder";

  return { classification, cpLoss, evalText };
}

export function detectPositionMotifs(fenAfterHuman, humanMoveResult) {
  const motifs = [];
  const chess = new Chess(fenAfterHuman);
  const humanColor = humanMoveResult?.color || "w";
  const oppColor = humanColor === "w" ? "b" : "w";

  // Check if any valuable human piece is attacked and undefended
  const files = ["a", "b", "c", "d", "e", "f", "g", "h"];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sqObj = chess.board()[r][c];
      if (!sqObj || sqObj.color !== humanColor || sqObj.type === "k" || sqObj.type === "p") continue;
      const square = `${files[c]}${8 - r}`;
      if (chess.isAttacked(square, oppColor) && !chess.isAttacked(square, humanColor)) {
        motifs.push(`undefended ${pieceWord(sqObj.type)} on ${square}`);
        break;
      }
    }
    if (motifs.length) break;
  }

  if (humanMoveResult?.captured) {
    motifs.push(`captured on ${humanMoveResult.to}`);
  }
  if (chess.isCheck()) {
    motifs.push("gave check");
  }
  if (humanMoveResult?.flags?.includes("k") || humanMoveResult?.flags?.includes("q")) {
    motifs.push("castled king to safety");
  } else if (chess.moveNumber() >= 10) {
    // Check if king still on starting square
    const kingSquare = humanColor === "w" ? "e1" : "e8";
    const kp = chess.get(kingSquare);
    if (kp?.type === "k" && kp?.color === humanColor) {
      motifs.push("king still in the center");
    }
  }

  return motifs.slice(0, 3);
}

function pieceWord(type) {
  return { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" }[type] || "piece";
}
