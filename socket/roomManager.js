const { Chess } = require("chess.js");
const crypto = require("crypto");
const { v4: uuid } = require("uuid");
const { ECO } = require("chess-openings");
const { adminAuth, db, Timestamp, FieldValue, hasServiceAccount } = require("../config/firebase-admin");
const { resolveSetup, getBotPersona } = require("../services/chessSetups");

const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const issuedRoomCodes = new Set();

function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_CHARS[crypto.randomInt(0, ROOM_CODE_CHARS.length)];
    }
    if (!existingRooms.has(code) && !issuedRoomCodes.has(code)) {
      if (issuedRoomCodes.size > 5000) issuedRoomCodes.clear();
      issuedRoomCodes.add(code);
      return code;
    }
  }
  return uuid().slice(0, 8).toUpperCase();
}

const ecoBook = new ECO();

function asObj(raw) {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

/**
 * Standard ELO calculation (K = 32), clamped cleanly at 0 minimum.
 * scoreA: 1 = White win, 0.5 = draw, 0 = White loss.
 */
function calculateElo(ratingA, ratingB, scoreA) {
  const K = 32;
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const deltaA = Math.round(K * (scoreA - expectedA));
  return {
    newA: Math.max(0, ratingA + deltaA),
    newB: Math.max(0, ratingB - deltaA),
    changeA: deltaA === 0 ? 0 : deltaA,
    changeB: deltaA === 0 ? 0 : -deltaA,
  };
}

class GameTimer {
  constructor(roomId, io, initialSeconds = 600) {
    this.roomId = roomId;
    this.io = io;
    this.initialSeconds = initialSeconds;
    this.white = initialSeconds;
    this.black = initialSeconds;
    this.active = null;
    this.interval = null;
    this.onTimeout = null;
  }

  start(firstColor = "w") {
    if (this.initialSeconds <= 0) return;
    this.active = firstColor;
    this._startTick();
  }

  switch(toColor) {
    if (this.initialSeconds <= 0) return;
    this.active = toColor;
  }

  pause() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  _startTick() {
    this.pause();
    this.interval = setInterval(() => {
      if (!this.active) return;
      this[this.active] = Math.max(0, this[this.active] - 1);
      this.io.to(this.roomId).emit("timerTick", {
        white: this.white,
        black: this.black,
      });
      if (this[this.active] <= 0) {
        this.pause();
        this.onTimeout?.(this.active);
      }
    }, 1000);
    this.interval.unref?.();
  }
}

class Room {
  constructor(id, io, options = {}) {
    this.id = id;
    this.io = io;
    this.chess = new Chess();
    this.timeControlSeconds = options.timeControlSeconds ?? 600;
    this.isAI = !!options.isAI;
    this.aiDifficulty = options.aiDifficulty ?? 12;
    this.aiColor = this.isAI ? (options.aiColor === "w" ? "w" : "b") : null;
    this.allowGuest = !!options.allowGuest;
    this.skipPersistence = !!options.skipPersistence;
    this.setup = resolveSetup(options.setupKey || "standard");
    this.startFen = null;
    this.basePly = 0;
    this.white = null; // { uid, displayName, photoURL, rating, vip, socketId }
    this.black = null;
    this.spectators = new Set();
    this.state = "waiting"; // 'waiting' | 'playing' | 'ended'
    this.startedAt = null;
    this.opening = null;
    this.lastMove = null;
    this.drawOfferBy = null;
    this.rematchRequests = new Set();
    this.disconnectTimers = new Map();
    this.cleanupTimer = null;

    this._applyInitialSetup();

    this.timer = new GameTimer(id, io, this.timeControlSeconds);
    this.timer.onTimeout = (color) => this._handleTimeout(color);

    if (this.isAI) {
      const botSlot = {
        uid: null,
        displayName: `Master Ammar · ${getBotPersona(this.aiDifficulty).name}`,
        photoURL: null,
        rating: Math.max(200, Math.round(this.aiDifficulty * 75)),
        socketId: "AI",
      };
      if (this.aiColor === "w") this.white = botSlot;
      else this.black = botSlot;
    }
  }

  _applyInitialSetup() {
    this.chess = new Chess();
    this.lastMove = null;
    this.startFen = null;
    this.opening = null;
    if (this.setup?.fen) {
      this.chess.load(this.setup.fen);
      this.startFen = this.setup.fen;
      this.basePly = 0;
      this.opening = this.setup.label;
    } else {
      for (const san of this.setup?.moves || []) {
        const m = this.chess.move(san);
        if (m) this.lastMove = { from: m.from, to: m.to };
      }
      this.basePly = this.chess.history().length;
      if (this.setup?.key && this.setup.key !== "standard") {
        this.opening = this.setup.label;
      }
    }
  }

  reserveSlot(user, preferredColor = "w") {
    const order = preferredColor === "b" ? ["b", "w"] : ["w", "b"];
    for (const c of order) {
      if (c === "w" && !this.white) {
        this.white = { ...user, socketId: null };
        return "w";
      }
      if (c === "b" && !this.black) {
        this.black = { ...user, socketId: null };
        return "b";
      }
    }
    return null;
  }

  _isSocketConnected(socketId) {
    if (!socketId || socketId === "AI") return false;
    const map = this.io.sockets?.sockets;
    if (!map) return true;
    return !!map.get(socketId)?.connected;
  }

  joinGameSocket(socket, user) {
    let role = null;

    // 1. Rebind existing slot by UID (e.g. lobby -> /game/:roomId navigation or page refresh)
    if (
      user?.uid &&
      this.white?.uid === user.uid &&
      (!this._isSocketConnected(this.white.socketId) || this.white.socketId === socket.id)
    ) {
      this.white.socketId = socket.id;
      role = "w";
    } else if (
      user?.uid &&
      this.black?.uid === user.uid &&
      (!this._isSocketConnected(this.black.socketId) || this.black.socketId === socket.id)
    ) {
      this.black.socketId = socket.id;
      role = "b";
    } else if (this.white && !this.white.socketId && !this.white.uid) {
      // Guest creator joining their own room
      this.white.socketId = socket.id;
      role = "w";
    } else if (!this.white) {
      this.white = { ...user, socketId: socket.id };
      role = "w";
    } else if (!this.black) {
      this.black = { ...user, socketId: socket.id };
      role = "b";
    } else if (this.black && !this.black.socketId) {
      this.black.socketId = socket.id;
      role = "b";
    }

    if (!role) {
      this.spectators.add(socket.id);
      socket.join(this.id);
      socket.emit("spectatorRole");
      socket.emit("boardState", this.chess.fen());
      socket.emit("gameMeta", this._meta());
      socket.emit("timerTick", { white: this.timer.white, black: this.timer.black });
      return null;
    }

    // Cancel any pending disconnect forfeit timer or room cleanup timer for this role
    if (this.disconnectTimers.has(role)) {
      clearTimeout(this.disconnectTimers.get(role));
      this.disconnectTimers.delete(role);
    }
    this._clearCleanup();

    socket.join(this.id);
    socket.emit("playerRole", role);
    socket.emit("boardState", this.chess.fen());
    socket.emit("timerTick", { white: this.timer.white, black: this.timer.black });

    // Start game if both seats are live in the room
    const whiteReady = !!(this.white?.socketId);
    const blackReady = !!(this.black?.socketId);
    if (whiteReady && blackReady && this.state === "waiting") {
      this._startGame();
    } else {
      this.io.to(this.id).emit("gameMeta", this._meta());
    }

    return role;
  }

  _startGame() {
    this.state = "playing";
    this.startedAt = new Date();
    this.io.to(this.id).emit("gameStart", {
      white: this._publicPlayer(this.white),
      black: this._publicPlayer(this.black),
      isAI: this.isAI,
      aiColor: this.aiColor,
      aiDifficulty: this.aiDifficulty,
    });
    this.io.to(this.id).emit("boardState", this.chess.fen());
    this.io.to(this.id).emit("gameMeta", this._meta());
    this.timer.start(this.chess.turn());
  }

  handleMove(socket, move, { asAI = false } = {}) {
    if (this.state !== "playing") {
      return socket.emit("errorMessage", "Game is not in progress.");
    }

    const aiTurnColor = this.aiColor || "b";
    const color = asAI ? aiTurnColor : this._colorOf(socket.id);
    if (!color) return socket.emit("errorMessage", "Spectators cannot make moves.");
    const humanSlot = aiTurnColor === "w" ? this.black : this.white;
    if (asAI && (!this.isAI || humanSlot?.socketId !== socket.id)) {
      return socket.emit("errorMessage", "Unauthorized AI move.");
    }
    if (this.chess.turn() !== color) {
      return socket.emit("errorMessage", "Wait for your turn!");
    }

    if (!move || typeof move !== "object" || typeof move.from !== "string" || typeof move.to !== "string") {
      return socket.emit("errorMessage", "Invalid move parameters.");
    }
    const cleanMove = {
      from: move.from.slice(0, 2),
      to: move.to.slice(0, 2),
    };
    if (move.promotion !== undefined && move.promotion !== null) {
      if (!["q", "r", "b", "n"].includes(move.promotion)) {
        return socket.emit("errorMessage", "Invalid promotion piece.");
      }
      cleanMove.promotion = move.promotion;
    }

    const piece = this.chess.get(cleanMove.from);
    if (!piece) return socket.emit("errorMessage", "No piece at starting square.");
    if (piece.color !== color) return socket.emit("errorMessage", "You can only move your own pieces.");

    const targetRank = parseInt(cleanMove.to[1], 10);
    if (piece.type === "p" && (targetRank === 8 || targetRank === 1)) {
      cleanMove.promotion = cleanMove.promotion || "q";
    }

    let result = null;
    try {
      result = this.chess.move(cleanMove);
    } catch {
      result = null;
    }

    if (!result) {
      return socket.emit("errorMessage", "Illegal move according to chess rules!");
    }

    // Clear any stale draw offer after a move
    this.drawOfferBy = null;
    this.lastMove = { from: result.from, to: result.to };

    // Update opening name if position matches ECO book
    try {
      const entry = ecoBook.lookupSync(this.chess.fen());
      if (entry?.name) {
        this.opening = entry.code ? `${entry.code}: ${entry.name}` : entry.name;
      }
    } catch {
      // Ignore opening lookup errors
    }

    this.timer.switch(this.chess.turn());

    this.io.to(this.id).emit("move", cleanMove);
    this.io.to(this.id).emit("boardState", this.chess.fen());
    this.io.to(this.id).emit("gameMeta", this._meta());

    if (this.chess.isCheckmate()) {
      this._endGame(color, "checkmate");
    } else if (this.chess.isDraw()) {
      const reason = this.chess.isStalemate() ? "stalemate" : "draw";
      this._endGame(null, reason);
    } else if (this.chess.isCheck()) {
      const checkedColor = this.chess.turn() === "w" ? "White" : "Black";
      this.io.to(this.id).emit("gameStatus", {
        type: "check",
        checkedColor,
        message: `Check! ${checkedColor} is in check.`,
      });
    }
  }

  handleResign(socket) {
    const color = this._colorOf(socket.id);
    if (!color || this.state !== "playing") return;
    const winnerColor = color === "w" ? "b" : "w";
    this._endGame(winnerColor, "resign");
  }

  handleDrawOffer(socket) {
    if (this.isAI) return socket.emit("errorMessage", "You cannot offer a draw to Stockfish AI.");
    const color = this._colorOf(socket.id);
    if (!color || this.state !== "playing") return;
    if (this.drawOfferBy === color) return;

    this.drawOfferBy = color;
    const opponentSocketId = color === "w" ? this.black?.socketId : this.white?.socketId;
    if (opponentSocketId) {
      this.io.to(opponentSocketId).emit("drawOffer", {
        fromColor: color,
        fromName: color === "w" ? this.white?.displayName : this.black?.displayName,
      });
    }
  }

  handleDrawResponse(socket, accepted) {
    const color = this._colorOf(socket.id);
    if (!color || !this.drawOfferBy || this.drawOfferBy === color) return;
    const offererSocketId = this._socketOf(this.drawOfferBy);
    if (accepted) {
      this._endGame(null, "agreement");
    } else {
      this.drawOfferBy = null;
      if (offererSocketId) this.io.to(offererSocketId).emit("drawDeclined");
    }
  }

  handleRematch(socket) {
    const color = this._colorOf(socket.id);
    if (!color || this.state !== "ended") return;

    if (this.isAI) {
      this._resetForRematch(true);
      return;
    }

    this.rematchRequests.add(color);
    if (this.rematchRequests.size >= 2) {
      this._resetForRematch(true);
    } else {
      const opponentSocketId = color === "w" ? this.black?.socketId : this.white?.socketId;
      if (opponentSocketId) {
        this.io.to(opponentSocketId).emit("rematchRequested", {
          byName: color === "w" ? this.white?.displayName : this.black?.displayName,
        });
      }
      socket.emit("gameStatus", "Rematch requested — waiting for opponent...");
    }
  }

  _resetForRematch(swapColors = true) {
    this._clearCleanup();
    for (const timerId of this.disconnectTimers.values()) clearTimeout(timerId);
    this.disconnectTimers.clear();

    this._applyInitialSetup();
    this.startedAt = null;
    this.drawOfferBy = null;
    this.rematchRequests.clear();

    if (swapColors) {
      const prevWhite = this.white;
      this.white = this.black;
      this.black = prevWhite;
      if (this.isAI) {
        this.aiColor = this.aiColor === "w" ? "b" : "w";
      }
    }

    this.timer.pause();
    this.timer = new GameTimer(this.id, this.io, this.timeControlSeconds);
    this.timer.onTimeout = (c) => this._handleTimeout(c);

    if (swapColors) {
      if (this.white?.socketId && this.white.socketId !== "AI") {
        this.io.to(this.white.socketId).emit("playerRole", "w");
      }
      if (this.black?.socketId && this.black.socketId !== "AI") {
        this.io.to(this.black.socketId).emit("playerRole", "b");
      }
    }

    this.io.to(this.id).emit("gameStatus", {
      type: "reset",
      message: swapColors ? "Rematch started! Good luck." : "New game started! The board has been reset.",
    });

    if (this.white?.socketId && this.black?.socketId) {
      this._startGame();
    } else {
      this.state = "waiting";
      this.io.to(this.id).emit("boardState", this.chess.fen());
      this.io.to(this.id).emit("gameMeta", this._meta());
    }
  }

  _handleTimeout(loserColor) {
    const winnerColor = loserColor === "w" ? "b" : "w";
    this._endGame(winnerColor, "timeout");
  }

  _scheduleCleanup(delayMs = 10 * 60_000) {
    this._clearCleanup();
    if (this.id === "practice-arena") return;
    this.cleanupTimer = setTimeout(() => {
      const hasWhite =
        this.isAI && this.aiColor === "w" ? false : this._isSocketConnected(this.white?.socketId);
      const hasBlack =
        this.isAI && this.aiColor !== "w" ? false : this._isSocketConnected(this.black?.socketId);
      if (!hasWhite && !hasBlack && this.state !== "playing") {
        this.dispose();
        rooms.delete(this.id);
      }
    }, delayMs);
    this.cleanupTimer.unref?.();
  }

  _clearCleanup() {
    if (this.cleanupTimer) {
      clearTimeout(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  dispose() {
    this.timer.pause();
    this._clearCleanup();
    for (const timerId of this.disconnectTimers.values()) clearTimeout(timerId);
    this.disconnectTimers.clear();
  }

  async _endGame(winnerColor, reason) {
    if (this.state === "ended") return;
    this.state = "ended";
    this.timer.pause();
    this._scheduleCleanup(10 * 60_000);

    const isDraw = !winnerColor;
    const playedPlies = Math.max(0, this.chess.history().length - this.basePly);
    const isAborted = playedPlies < 2;
    const winnerName =
      winnerColor === "w"
        ? this.white?.displayName || "White"
        : this.black?.displayName || "Black";
    const loserName =
      winnerColor === "w"
        ? this.black?.displayName || "Black"
        : this.white?.displayName || "White";

    const eloData = isAborted ? null : await this._saveGame(winnerColor, reason, isDraw);

    this.io.to(this.id).emit("gameStatus", {
      type: isDraw
        ? "draw"
        : reason === "timeout"
          ? "timeout"
          : reason === "resign"
            ? "resign"
            : "checkmate",
      winner: winnerName,
      loser: loserName,
      winnerColor,
      reason,
      aborted: isAborted,
      gameId: eloData?.saved ? this.id : null,
      eloChange: eloData?.eloChange || null,
      opening: this.opening,
      message: isAborted
        ? `Game aborted (${reason}, fewer than 2 moves)`
        : isDraw
          ? `Draw — ${reason}`
          : `${winnerName} wins by ${reason}!`,
    });
    this.io.to(this.id).emit("gameMeta", this._meta());
  }

  async _saveGame(winnerColor, reason, isDraw) {
    if (this.skipPersistence) return null;
    if (!hasServiceAccount) {
      console.warn(`[Room ${this.id}] Skipping Firestore game save (no service account JSON).`);
      return null;
    }
    const playedPlies = Math.max(0, this.chess.history().length - this.basePly);
    if (playedPlies < 2) return null;

    const playerUids = [this.white?.uid, this.black?.uid].filter(Boolean);
    if (!playerUids.length) return null;

    const now = new Date();
    const durationSeconds = this.startedAt
      ? Math.max(1, Math.round((now.getTime() - this.startedAt.getTime()) / 1000))
      : 0;

    try {
      const whiteRef = this.white?.uid ? db.collection("users").doc(this.white.uid) : null;
      const blackRef = this.black?.uid ? db.collection("users").doc(this.black.uid) : null;
      const [whiteSnap, blackSnap] = await Promise.all([
        whiteRef ? whiteRef.get() : Promise.resolve(null),
        blackRef ? blackRef.get() : Promise.resolve(null),
      ]);

      const whiteRating = whiteSnap?.exists
        ? whiteSnap.data()?.stats?.rating ?? this.white?.rating ?? 0
        : this.white?.rating ?? 0;
      const blackRating = blackSnap?.exists
        ? blackSnap.data()?.stats?.rating ?? this.black?.rating ?? 0
        : this.black?.rating ?? 0;

      if (this.white) this.white.rating = whiteRating;
      if (this.black) this.black.rating = blackRating;

      const isRatedPvP = !!(this.white?.uid && this.black?.uid && !this.isAI);
      const isRatedBot = !!(this.isAI && (this.white?.uid || this.black?.uid));
      const isRated = isRatedPvP || isRatedBot;
      const scoreWhite = isDraw ? 0.5 : winnerColor === "w" ? 1 : 0;
      const eloResult = isRated
        ? calculateElo(whiteRating, blackRating, scoreWhite)
        : { newA: whiteRating, newB: blackRating, changeA: 0, changeB: 0 };

      const actualWhiteChange =
        isRated && (isRatedPvP || this.aiColor !== "w") ? eloResult.newA - whiteRating : 0;
      const actualBlackChange =
        isRated && (isRatedPvP || this.aiColor === "w") ? eloResult.newB - blackRating : 0;

      const gameDoc = {
        roomId: this.id,
        playerUids,
        isAI: this.isAI,
        white: this._publicPlayer(this.white),
        black: this._publicPlayer(this.black),
        moves: this.chess.history(),
        pgn: this.chess.pgn(),
        finalFen: this.chess.fen(),
        opening: this.opening || "Starting Position",
        result: isDraw ? "draw" : winnerColor === "w" ? "white" : "black",
        resultReason: reason,
        timeControlSeconds: this.timeControlSeconds,
        startedAt: Timestamp.fromDate(this.startedAt || now),
        endedAt: Timestamp.fromDate(now),
        durationSeconds,
        eloChange: {
          white: actualWhiteChange,
          black: actualBlackChange,
        },
      };

      await db.collection("games").doc(this.id).set(gameDoc);

      const batch = db.batch();
      let hasUserUpdates = false;

      if (whiteRef && whiteSnap?.exists && !(this.isAI && this.aiColor === "w")) {
        const statsUpdate = {
          gamesPlayed: FieldValue.increment(1),
          wins: FieldValue.increment(!isDraw && winnerColor === "w" ? 1 : 0),
          losses: FieldValue.increment(!isDraw && winnerColor === "b" ? 1 : 0),
          draws: FieldValue.increment(isDraw ? 1 : 0),
        };
        if (isRated) {
          statsUpdate.rating = eloResult.newA;
          this.white.rating = eloResult.newA;
        }
        batch.set(whiteRef, { stats: statsUpdate }, { merge: true });
        hasUserUpdates = true;
      }

      if (blackRef && blackSnap?.exists && !(this.isAI && this.aiColor !== "w")) {
        const statsUpdate = {
          gamesPlayed: FieldValue.increment(1),
          wins: FieldValue.increment(!isDraw && winnerColor === "b" ? 1 : 0),
          losses: FieldValue.increment(!isDraw && winnerColor === "w" ? 1 : 0),
          draws: FieldValue.increment(isDraw ? 1 : 0),
        };
        if (isRated) {
          statsUpdate.rating = eloResult.newB;
          this.black.rating = eloResult.newB;
        }
        batch.set(blackRef, { stats: statsUpdate }, { merge: true });
        hasUserUpdates = true;
      }

      if (hasUserUpdates) {
        await batch.commit();
      }
      return { saved: true, eloChange: gameDoc.eloChange };
    } catch (err) {
      console.error(`[Room ${this.id}] Failed to save game to Firestore:`, err);
      return null;
    }
  }

  _colorOf(socketId) {
    if (this.white?.socketId === socketId) return "w";
    if (this.black?.socketId === socketId) return "b";
    return null;
  }

  _socketOf(color) {
    return color === "w" ? this.white?.socketId : this.black?.socketId;
  }

  _publicPlayer(p) {
    if (!p) return null;
    return {
      uid: p.uid || null,
      displayName: p.displayName || "Player",
      photoURL: p.photoURL || null,
      rating: p.rating ?? 0,
    };
  }

  _meta() {
    return {
      roomId: this.id,
      whiteConnected: !!this.white?.socketId,
      blackConnected: !!this.black?.socketId,
      white: this._publicPlayer(this.white),
      black: this._publicPlayer(this.black),
      turn: this.chess.turn(),
      fen: this.chess.fen(),
      startFen: this.startFen,
      basePly: this.basePly,
      moves: this.chess.history(),
      lastMove: this.lastMove,
      state: this.state,
      isAI: this.isAI,
      allowGuest: this.allowGuest,
      aiDifficulty: this.aiDifficulty,
      aiColor: this.aiColor,
      opening: this.opening,
      timeControlSeconds: this.timeControlSeconds,
    };
  }
}

const rooms = new Map();
const lobbyWaitingQueue = new Map(); // timeControlSeconds -> { room, lobbySocketId }

function getRoomForSocket(socketId) {
  for (const room of rooms.values()) {
    if (
      room.white?.socketId === socketId ||
      room.black?.socketId === socketId ||
      room.spectators.has(socketId)
    ) {
      return room;
    }
  }
  return null;
}

function initSocketHandlers(io) {
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    const rawGuest = socket.handshake.auth?.guestName;
    const cleanGuest = typeof rawGuest === "string" ? rawGuest.trim().slice(0, 28) : "";
    socket.guestName = cleanGuest || "Guest";

    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        let rating = 0;
        let profileName = null;
        if (hasServiceAccount) {
          try {
            const snap = await db.collection("users").doc(decoded.uid).get();
            if (snap.exists) {
              const data = snap.data();
              rating = data?.stats?.rating ?? 0;
              if (typeof data?.displayName === "string" && data.displayName.trim()) {
                profileName = data.displayName.trim();
              }
            }
          } catch {
            rating = 0;
          }
        }
        socket.user = {
          uid: decoded.uid,
          displayName: profileName || decoded.name || decoded.email?.split("@")[0] || "Player",
          photoURL: decoded.picture || null,
          rating,
          vip: decoded.vip === true,
        };
      } catch {
        socket.user = null;
      }
    } else {
      socket.user = null;
    }
    next();
  });

  // Legacy global practice room (/play) for zero-auth quick testing
  const practiceRoom = new Room("practice-arena", io, { timeControlSeconds: 0, allowGuest: true });
  rooms.set(practiceRoom.id, practiceRoom);

  io.on("connection", (socket) => {
    const userPayload = socket.user || {
      uid: null,
      displayName: socket.guestName || "Guest",
      photoURL: null,
      rating: 0,
      vip: false,
    };

    // ── Lobby Matchmaking ───────────────────────────────────────
    socket.on("quickMatch", (raw) => {
      if (!socket.user?.uid) {
        return socket.emit("errorMessage", "Please sign in with Google to play ranked matches.");
      }

      const { timeControl = 600 } = asObj(raw);
      const tc = [60, 300, 600, 1800].includes(Number(timeControl)) ? Number(timeControl) : 600;

      // Clear any previous queue entry by this socket or user
      for (const [qTc, entry] of lobbyWaitingQueue.entries()) {
        if (entry.lobbySocketId === socket.id || entry.room.white?.uid === socket.user.uid) {
          entry.room.dispose();
          rooms.delete(entry.room.id);
          lobbyWaitingQueue.delete(qTc);
        }
      }

      const queued = lobbyWaitingQueue.get(tc);
      if (
        queued &&
        queued.lobbySocketId !== socket.id &&
        queued.room.white?.uid !== socket.user.uid &&
        queued.room.state === "waiting" &&
        !queued.room.black
      ) {
        queued.room.reserveSlot(userPayload);
        lobbyWaitingQueue.delete(tc);

        io.to(queued.lobbySocketId).emit("matched", { roomId: queued.room.id });
        socket.emit("matched", { roomId: queued.room.id });
      } else {
        const room = new Room(uuid(), io, { timeControlSeconds: tc });
        rooms.set(room.id, room);
        room.reserveSlot(userPayload);
        room._scheduleCleanup(5 * 60_000);
        lobbyWaitingQueue.set(tc, { room, lobbySocketId: socket.id });
        socket.emit("waitingForOpponent", { roomId: room.id, timeControl: tc });
      }
    });

    socket.on("cancelQuickMatch", () => {
      for (const [tc, entry] of lobbyWaitingQueue.entries()) {
        if (entry.lobbySocketId === socket.id) {
          entry.room.dispose();
          rooms.delete(entry.room.id);
          lobbyWaitingQueue.delete(tc);
        }
      }
    });

    socket.on("createRoom", (raw) => {
      if (!socket.user?.uid) {
        return socket.emit("errorMessage", "Please sign in with Google to create a room.");
      }
      const { timeControl = 600, setupKey = "standard", hostColor = "random" } = asObj(raw);
      const tc = [60, 300, 600, 1800].includes(Number(timeControl)) ? Number(timeControl) : 600;
      const resolvedHostColor =
        hostColor === "w" || hostColor === "b" ? hostColor : Math.random() < 0.5 ? "w" : "b";
      const code = generateRoomCode(rooms);
      const room = new Room(code, io, {
        timeControlSeconds: tc,
        setupKey: typeof setupKey === "string" ? setupKey : "standard",
        allowGuest: true,
      });
      rooms.set(room.id, room);
      room.reserveSlot(userPayload, resolvedHostColor);
      room._scheduleCleanup(10 * 60_000);
      socket.emit("roomCreated", { roomId: room.id });
    });

    socket.on("createAIGame", (raw) => {
      if (!socket.user?.uid) {
        return socket.emit("errorMessage", "Please sign in with Google to start a rated AI room.");
      }
      const { difficulty = 8, setupKey = "standard", hostColor = "random" } = asObj(raw);
      const diff = Math.min(20, Math.max(1, Number(difficulty) || 8));
      const resolvedHostColor =
        hostColor === "w" || hostColor === "b" ? hostColor : Math.random() < 0.5 ? "w" : "b";
      const aiColor = resolvedHostColor === "w" ? "b" : "w";
      const room = new Room(uuid(), io, {
        timeControlSeconds: 0,
        isAI: true,
        aiDifficulty: diff,
        aiColor,
        setupKey: typeof setupKey === "string" ? setupKey : "standard",
      });
      rooms.set(room.id, room);
      room.reserveSlot(userPayload, resolvedHostColor);
      room._scheduleCleanup(5 * 60_000);
      socket.emit("matched", { roomId: room.id });
    });

    // ── Room Join ───────────────────────────────────────────────
    socket.on("joinRoom", (raw) => {
      const { roomId } = asObj(raw);
      const targetId = typeof roomId === "string" && roomId.trim() ? roomId.trim() : practiceRoom.id;
      const room = rooms.get(targetId) || rooms.get(targetId.toUpperCase());
      if (!room) {
        if (targetId !== practiceRoom.id && !socket.user?.uid) {
          return socket.emit("errorMessage", "Authentication required to join match rooms.");
        }
        return socket.emit("errorMessage", "Room not found or expired.");
      }
      if (room.id !== practiceRoom.id && !room.allowGuest && !socket.user?.uid) {
        return socket.emit("errorMessage", "Authentication required to join match rooms.");
      }
      room.joinGameSocket(socket, userPayload);
    });

    // ── Gameplay Events ─────────────────────────────────────────
    socket.on("move", (move) => {
      const room = getRoomForSocket(socket.id);
      if (!room) return socket.emit("errorMessage", "No active room found.");
      room.handleMove(socket, move);
    });

    socket.on("aiMove", (move) => {
      const room = getRoomForSocket(socket.id);
      if (!room) return;
      room.handleMove(socket, move, { asAI: true });
    });

    socket.on("resign", () => {
      const room = getRoomForSocket(socket.id);
      room?.handleResign(socket);
    });

    socket.on("offerDraw", () => {
      const room = getRoomForSocket(socket.id);
      room?.handleDrawOffer(socket);
    });

    socket.on("respondDraw", (raw) => {
      const { accepted } = asObj(raw);
      const room = getRoomForSocket(socket.id);
      room?.handleDrawResponse(socket, !!accepted);
    });

    socket.on("requestRematch", () => {
      const room = getRoomForSocket(socket.id);
      room?.handleRematch(socket);
    });

    socket.on("resetGame", () => {
      const room = getRoomForSocket(socket.id);
      if (!room) return;
      if (room.id === practiceRoom.id || room.isAI) {
        room._resetForRematch(false);
      }
    });

    socket.on("chatMessage", (text) => {
      if (typeof text !== "string" || !text.trim() || text.length > 200) return;
      const room = getRoomForSocket(socket.id);
      if (!room) return;
      io.to(room.id).emit("chatMessage", {
        sender: userPayload.displayName,
        text: text.trim(),
      });
    });

    // ── Disconnect Handling ─────────────────────────────────────
    socket.on("disconnect", () => {
      // Remove from lobby waiting queue if still in lobby
      for (const [tc, entry] of lobbyWaitingQueue.entries()) {
        if (entry.lobbySocketId === socket.id) {
          entry.room.dispose();
          rooms.delete(entry.room.id);
          lobbyWaitingQueue.delete(tc);
        }
      }

      const room = getRoomForSocket(socket.id);
      if (!room) return;

      const color = room._colorOf(socket.id);
      if (color) {
        if (color === "w") room.white.socketId = null;
        if (color === "b") room.black.socketId = null;

        if (room.id === practiceRoom.id) {
          if (!room.white?.socketId && !room.black?.socketId) {
            room.chess = new Chess();
            room.lastMove = null;
            room.opening = null;
            room.state = "waiting";
          }
          io.to(room.id).emit("gameMeta", room._meta());
          return;
        }

        if (room.state === "playing" && !room.isAI) {
          io.to(room.id).emit("gameStatus", {
            type: "disconnect",
            message: `${color === "w" ? "White" : "Black"} disconnected — 30s to reconnect...`,
          });
          io.to(room.id).emit("gameMeta", room._meta());

          const timerId = setTimeout(() => {
            if (room.state === "playing") {
              const winnerColor = color === "w" ? "b" : "w";
              room._endGame(winnerColor, "disconnect");
            }
          }, 30_000);
          timerId.unref?.();
          room.disconnectTimers.set(color, timerId);
        } else {
          room._scheduleCleanup(5 * 60_000);
        }
      }

      room.spectators.delete(socket.id);
    });
  });
}

module.exports = { initSocketHandlers, rooms, Room, GameTimer, calculateElo };
