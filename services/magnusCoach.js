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

const VALID_COACH_LANGUAGES = new Set(["en", "id", "id-en"]);

function normalizeCoachLanguage(lang) {
  return VALID_COACH_LANGUAGES.has(lang) ? lang : "en";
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
    language,
  } = ctx;

  const lang = normalizeCoachLanguage(language);
  const pawns = ((cpLoss || 0) / 100).toFixed(1);

  if (lang === "id") {
    if (question) {
      const bestTip = bestMove ? ` Perhatikan langkah ${bestMove} sebagai opsi yang lebih kuat.` : "";
      const motifTip = motifs.length ? ` Waspadai: ${motifs.join(", ")}.` : "";
      return `Di posisi ini${opening ? ` (${opening})` : ""}, fokus pada aktivitas perwira dan keamanan raja.${bestTip}${motifTip}`;
    }

    const openingNote = opening ? ` Kita sedang di jalur ${opening}.` : "";
    const motifNote = motifs.length ? ` Catatan: ${motifs[0]}.` : "";

    if (classification === "Blunder") {
      return `Hati-hati — ${yourMove}?? kehilangan sekitar ${pawns} pion.${motifNote}${bestMove ? ` ${bestMove} jauh lebih kuat di sini.` : ""}${magnusMove ? ` Saya balas dengan ${magnusMove}.` : ""}`;
    }
    if (classification === "Mistake") {
      return `${yourMove}? memberi saya peluang bagus (~${pawns} pion hilang).${motifNote}${bestMove ? ` ${bestMove} menjaga posisi jauh lebih solid.` : ""}${magnusMove ? ` Saya tekan dengan ${magnusMove}.` : ""}`;
    }
    if (classification === "Inaccuracy") {
      return `${yourMove}?! agak kurang akurat.${bestMove ? ` ${bestMove} memberi tekanan lebih kuat di pusat.` : ""}${openingNote}${magnusMove ? ` Sekarang saya mainkan ${magnusMove} untuk jaga tensi.` : ""}`;
    }
    if (classification === "Best") {
      return `Langkah tajam — ${yourMove} sangat tepat.${openingNote}${magnusMove ? ` Saya uji dengan ${magnusMove}.` : ""}`;
    }
    return `Langkah solid dengan ${yourMove}.${openingNote}${magnusMove ? ` Mari lihat bagaimana kamu merespons ${magnusMove}.` : ""}`;
  }

  if (lang === "id-en") {
    if (question) {
      const bestTip = bestMove ? ` Coba cek ${bestMove}, itu opsi yang lebih strong.` : "";
      const motifTip = motifs.length ? ` Watch out buat: ${motifs.join(", ")}.` : "";
      return `Di posisi ini${opening ? ` (${opening})` : ""}, fokus ke piece activity dan king safety dulu ya.${bestTip}${motifTip}`;
    }

    const openingNote = opening ? ` Kita lagi di ${opening}.` : "";
    const motifNote = motifs.length ? ` Notice ya: ${motifs[0]}.` : "";

    if (classification === "Blunder") {
      return `Careful ya — ${yourMove}?? kecolongan sekitar ${pawns} pion nih.${motifNote}${bestMove ? ` ${bestMove} jauh lebih aman dan kuat di sini.` : ""}${magnusMove ? ` Aku punish pakai ${magnusMove}.` : ""}`;
    }
    if (classification === "Mistake") {
      return `${yourMove}? kasih aku chance bagus (~${pawns} pion loss).${motifNote}${bestMove ? ` ${bestMove} bikin posisi kamu jauh lebih solid.` : ""}${magnusMove ? ` Aku press lagi pakai ${magnusMove}.` : ""}`;
    }
    if (classification === "Inaccuracy") {
      return `${yourMove}?! slightly kurang pas aja.${bestMove ? ` ${bestMove} lebih kerasa pressure-nya ke center.` : ""}${openingNote}${magnusMove ? ` Sekarang aku main ${magnusMove} biar tension tetap jalan.` : ""}`;
    }
    if (classification === "Best") {
      return `Tajam banget — ${yourMove} udah on point!${openingNote}${magnusMove ? ` Coba aku tes pakai ${magnusMove}.` : ""}`;
    }
    return `Nice, solid move pakai ${yourMove}.${openingNote}${magnusMove ? ` Let's see kamu handle ${magnusMove} ya.` : ""}`;
  }

  if (question) {
    const bestTip = bestMove ? ` Look closely at ${bestMove} as a stronger option.` : "";
    const motifTip = motifs.length ? ` Watch out for: ${motifs.join(", ")}.` : "";
    return `In this position${opening ? ` (${opening})` : ""}, focus on piece activity and king safety.${bestTip}${motifTip}`;
  }

  const openingNote = opening ? ` We're in the ${opening}.` : "";
  const motifNote = motifs.length ? ` Notice: ${motifs[0]}.` : "";

  if (classification === "Blunder") {
    return `Careful — ${yourMove}?? drops around ${pawns} pawns.${motifNote}${bestMove ? ` ${bestMove} was much stronger here.` : ""}${magnusMove ? ` I'm punishing it with ${magnusMove}.` : ""}`;
  }
  if (classification === "Mistake") {
    return `${yourMove}? gives me real chances here (~${pawns} pawns lost).${motifNote}${bestMove ? ` ${bestMove} kept the position much tighter.` : ""}${magnusMove ? ` I'll press with ${magnusMove}.` : ""}`;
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
  const language = normalizeCoachLanguage(payload.language);
  const studentColor = payload.studentColor === "Black" ? "Black" : "White";
  const masterAmmarColor = studentColor === "Black" ? "White" : "Black";
  const ctx = { ...payload, opening, language, studentColor, masterAmmarColor };

  if (!apiKey) {
    return { text: generateLocalCoachReply(ctx), source: "local", opening, language };
  }

  const primaryModel = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const modelsToTry = Array.from(new Set([primaryModel, "gemini-3.5-flash-lite", "gemini-3.8-flash"]));

  const languageRuleByMode = {
    en: "Respond in crisp, natural English.",
    id: "Respond naturally in fluent Bahasa Indonesia (warm, supportive coach tone; keep standard chess move notation like Nf3, O-O, e4 unchanged).",
    "id-en": "Respond naturally in Indoglish (casual conversational Indonesian mixed smoothly with English chess terms, like 'Tajam banget — Nf3 kontrol center-nya mantap, sekarang aku balas ...'; keep standard chess move notation like Nf3, O-O, e4 unchanged).",
  };

  const systemInstruction = [
    `You are Master Ammar, an elite, supportive chess coach and opponent playing ${masterAmmarColor} in the relentless, practical, endgame-grinding style of Magnus Carlsen against the student (${studentColor}).`,
    "Speak calmly, practically, and concisely (2-3 short sentences max, plain text, no markdown headings).",
    languageRuleByMode[language],
    "Focus on practical chess: piece activity, pawn tension, king safety, and endgame technique.",
    `CRITICAL: The student is ${studentColor} and you (Master Ammar) are ${masterAmmarColor}. Never attribute ${masterAmmarColor}'s moves to the student or vice versa.`,
    "Never invent or mention chess moves or squares that contradict the verified engine facts provided.",
    `If the student made an inaccuracy/mistake/blunder, explain briefly why it hurts and mention engineBestMoveForStudent.`,
    "If the student played Best/Good, briefly acknowledge it and explain the idea behind your reply (masterAmmarReply).",
  ].join(" ");

  const promptData = {
    studentColor,
    masterAmmarColor,
    responseLanguage: language,
    fen: ctx.fen,
    opening: ctx.opening || "Middlegame/Endgame",
    studentMove: ctx.yourMove || null,
    classification: ctx.classification || null,
    centipawnLoss: ctx.cpLoss ?? null,
    engineBestMoveForStudent: ctx.bestMove || null,
    masterAmmarReply: ctx.magnusMove || null,
    evalText: ctx.evalText || null,
    detectedMotifs: ctx.motifs || [],
    legalSample: ctx.legalSample || [],
    studentQuestion: ctx.question || null,
  };

  const userPrompt = ctx.question
    ? `Verified position context:\n${JSON.stringify(promptData)}\n\nAnswer the student's question directly as Master Ammar in 2-3 concise sentences following responseLanguage (${language}).`
    : `Verified move context:\n${JSON.stringify(promptData)}\n\nGive brief, insightful live coaching as Master Ammar in 2-3 concise sentences following responseLanguage (${language}).`;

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
            maxOutputTokens: 180,
          },
        }),
      });
      clearTimeout(timeoutId);

      if (!response.ok) continue;

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) {
        return { text, source: model, opening, language };
      }
    } catch {
      // Try next model or fall back to local coach
    }
  }

  return { text: generateLocalCoachReply(ctx), source: "local-fallback", opening, language };
}

module.exports = {
  askGeminiMagnusCoach,
  generateLocalCoachReply,
  detectOpeningFromFen,
  normalizeCoachLanguage,
};
