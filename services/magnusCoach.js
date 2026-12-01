const { ECO } = require("chess-openings");
require("dotenv").config();

const ecoBook = new ECO();

function detectOpeningFromFen(fen) {
  try {
    const entry = ecoBook.lookupSync(fen);
    if (!entry?.name) return null;
    return entry.code ? `${entry.code}: ${entry.name}` : entry.name;
  } catch {
    return null;
  }
}

function generateLocalCoachReply(ctx) {
  const {
    yourMove,
    bestMove,
    magnusMove,
    classification,
    cpLoss,
    opening,
    motifs = [],
    question,
  } = ctx;

  if (question) {
    const bestTip = bestMove ? ` Look closely at ${bestMove} as a stronger option.` : "";
    const motifTip = motifs.length ? ` Watch out for: ${motifs.join(", ")}.` : "";
    return `In this position${opening ? ` (${opening})` : ""}, focus on piece activity and king safety.${bestTip}${motifTip}`;
  }

  const openingNote = opening ? ` We're in the ${opening}.` : "";
  const motifNote = motifs.length ? ` Notice: ${motifs[0]}.` : "";

  if (classification === "Blunder") {
    return `Careful — ${yourMove}?? drops around ${(cpLoss / 100).toFixed(1)} pawns.${motifNote}${bestMove ? ` ${bestMove} was much stronger here.` : ""}${magnusMove ? ` I'm punishing it with ${magnusMove}.` : ""}`;
  }
  if (classification === "Mistake") {
    return `${yourMove}? gives me real chances here (~${(cpLoss / 100).toFixed(1)} pawns lost).${motifNote}${bestMove ? ` ${bestMove} kept the position much tighter.` : ""}${magnusMove ? ` I'll press with ${magnusMove}.` : ""}`;
  }
  if (classification === "Inaccuracy") {
    return `${yourMove}?! is a bit imprecise.${bestMove ? ` ${bestMove} puts more pressure on the center.` : ""}${openingNote}${magnusMove ? ` Now I'll play ${magnusMove} to keep tension.` : ""}`;
  }
  if (classification === "Best") {
    return `Sharp move — ${yourMove} is right on the money.${openingNote}${magnusMove ? ` I'll test you with ${magnusMove}.` : ""}`;
  }
  return `Solid move with ${yourMove}.${openingNote}${magnusMove ? ` Let's see how you handle ${magnusMove}.` : ""}`;
}

async function askGeminiMagnusCoach(payload) {
  const apiKey = process.env.GEMINI_API_KEY;
  const opening = payload.opening || detectOpeningFromFen(payload.fen);
  const ctx = { ...payload, opening };

  if (!apiKey) {
    return { text: generateLocalCoachReply(ctx), source: "local", opening };
  }

  const primaryModel = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const modelsToTry = Array.from(new Set([primaryModel, "gemini-3.5-flash-lite", "gemini-3.8-flash"]));

  const systemInstruction = [
    "You are Master Ammar, an elite chess coach and opponent playing Black in the relentless, practical, endgame-grinding style of Magnus Carlsen against the student (White).",
    "Speak calmly, practically, and concisely (2-3 short sentences max, plain text, no markdown headings).",
    "Focus on practical chess: piece activity, pawn tension, king safety, and endgame technique.",
    "CRITICAL: The student is White and you (Master Ammar) are Black. Never attribute Black's moves to the student or vice versa.",
    "Never invent or mention chess moves or squares that contradict the verified engine facts provided.",
    "If the student made an inaccuracy/mistake/blunder, explain briefly why it hurts and mention engineBestMoveForWhite.",
    "If the student played Best/Good, briefly acknowledge it and explain the idea behind your reply (masterAmmarReplyBlack).",
  ].join(" ");

  const promptData = {
    studentColor: "White",
    masterAmmarColor: "Black",
    fen: ctx.fen,
    opening: ctx.opening || "Middlegame/Endgame",
    studentMoveWhite: ctx.yourMove || null,
    classification: ctx.classification || null,
    centipawnLoss: ctx.cpLoss ?? null,
    engineBestMoveForWhite: ctx.bestMove || null,
    masterAmmarReplyBlack: ctx.magnusMove || null,
    evalText: ctx.evalText || null,
    detectedMotifs: ctx.motifs || [],
    legalSample: ctx.legalSample || [],
    studentQuestion: ctx.question || null,
  };

  const userPrompt = ctx.question
    ? `Verified position context:\n${JSON.stringify(promptData)}\n\nAnswer the student's question directly as Master Ammar in 2-3 concise sentences.`
    : `Verified move context:\n${JSON.stringify(promptData)}\n\nGive brief, insightful live coaching as Master Ammar in 2-3 concise sentences.`;

  for (const model of modelsToTry) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.55,
            maxOutputTokens: 160,
          },
        }),
      });
      clearTimeout(timeoutId);

      if (!response.ok) continue;

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) {
        return { text, source: model, opening };
      }
    } catch {
      // Try next model or fall back to local coach
    }
  }

  return { text: generateLocalCoachReply(ctx), source: "local-fallback", opening };
}

module.exports = {
  askGeminiMagnusCoach,
  generateLocalCoachReply,
  detectOpeningFromFen,
};
