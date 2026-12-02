const CHESS_SETUPS = {
  standard: { label: "Standard Starting Position", group: "standard", moves: [] },
  najdorf: {
    label: "Sicilian Defense: Najdorf",
    group: "opening",
    moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"],
  },
  ruy: {
    label: "Ruy Lopez: Morphy Defense",
    group: "opening",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6", "O-O", "Be7"],
  },
  giuoco: {
    label: "Italian Game: Giuoco Piano",
    group: "opening",
    moves: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "c3", "Nf6"],
  },
  qgd: {
    label: "Queen's Gambit Declined",
    group: "opening",
    moves: ["d4", "d5", "c4", "e6", "Nc3", "Nf6", "Bg5", "Be7"],
  },
  kid: {
    label: "King's Indian Defense",
    group: "opening",
    moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6"],
  },
  carokann: {
    label: "Caro-Kann: Classical",
    group: "opening",
    moves: ["e4", "c6", "d4", "d5", "Nc3", "dxe4", "Nxe4", "Bf5"],
  },
  french: {
    label: "French Defense: Winawer",
    group: "opening",
    moves: ["e4", "e6", "d4", "d5", "Nc3", "Bb4"],
  },
  london: {
    label: "London System",
    group: "opening",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "c5", "c3"],
  },
  gambit: {
    label: "King's Gambit Accepted",
    group: "opening",
    moves: ["e4", "e5", "f4", "exf4", "Nf3", "g5"],
  },
  lucena: {
    label: "Endgame: Lucena Bridge",
    group: "endgame",
    fen: "4K3/4P1k1/8/8/8/8/3r4/5R2 w - - 0 1",
  },
  philidor: {
    label: "Endgame: Philidor Defense",
    group: "endgame",
    fen: "4k3/8/8/4P3/4K3/8/r7/5R2 b - - 0 1",
  },
  oppBishops: {
    label: "Endgame: Opposite-Color Bishops",
    group: "endgame",
    fen: "8/5pk1/6p1/3B4/3P1P2/6P1/4b1K1/8 w - - 0 1",
  },
  queenVsRook: {
    label: "Endgame: Queen vs Rook",
    group: "endgame",
    fen: "4k3/8/3Q4/4K3/8/8/r7/8 w - - 0 1",
  },
};

function resolveSetup(setupKey = "standard") {
  if (setupKey === "surprise") {
    const keys = Object.keys(CHESS_SETUPS).filter((k) => k !== "standard");
    const pickedKey = keys[Math.floor(Math.random() * keys.length)] || "najdorf";
    return { key: pickedKey, ...CHESS_SETUPS[pickedKey] };
  }
  const key = CHESS_SETUPS[setupKey] ? setupKey : "standard";
  return { key, ...CHESS_SETUPS[key] };
}

function getBotPersona(difficulty = 12) {
  const skill = Number(difficulty) || 12;
  if (skill <= 6) return { name: "Warmup", tagline: "Chill & forgiving" };
  if (skill <= 13) return { name: "Trickster", tagline: "Club traps & tactics" };
  if (skill <= 17) return { name: "Fierce", tagline: "Sharp positional play" };
  return { name: "Final Boss", tagline: "Full Grandmaster grit" };
}

module.exports = { CHESS_SETUPS, resolveSetup, getBotPersona };
