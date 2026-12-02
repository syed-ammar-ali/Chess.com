const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { initSocketHandlers, rooms, Room, calculateElo } = require("../socket/roomManager");
const { generateLocalCoachReply, detectOpeningFromFen, normalizeCoachLanguage } = require("../services/magnusCoach");

function createMockIo() {
  const events = [];
  const io = {
    to(target) {
      return {
        emit(event, payload) {
          events.push({ target, event, payload });
        },
      };
    },
    events,
  };
  return io;
}

function createMockSocket(id) {
  const emitted = [];
  const joined = [];
  return {
    id,
    emitted,
    joined,
    join(roomId) {
      joined.push(roomId);
    },
    emit(event, payload) {
      emitted.push({ event, payload });
    },
  };
}

describe("calculateElo", () => {
  it("calculates +16 / -16 for equal 1200 players when White wins", () => {
    const res = calculateElo(1200, 1200, 1);
    assert.equal(res.newA, 1216);
    assert.equal(res.newB, 1184);
    assert.equal(res.changeA, 16);
    assert.equal(res.changeB, -16);
  });

  it("gives 0 change on draw between equal players", () => {
    const res = calculateElo(1200, 1200, 0.5);
    assert.equal(res.changeA, 0);
    assert.equal(res.changeB, 0);
  });

  it("clamps minimum rating at 0 and rewards wins from 0 rating", () => {
    const lossAtZero = calculateElo(5, 5, 0);
    assert.equal(lossAtZero.newA, 0);

    const winFromZero = calculateElo(0, 900, 1);
    assert.ok(winFromZero.newA > 25 && winFromZero.changeA > 25);
  });
});

describe("Room lifecycle & chess rules", () => {
  it("rebinds player slot by uid across lobby-to-game transition and starts game", () => {
    const io = createMockIo();
    const room = new Room("room-1", io, { timeControlSeconds: 600 });

    const whiteUser = { uid: "u-white", displayName: "Alice", rating: 1250 };
    const blackUser = { uid: "u-black", displayName: "Bob", rating: 1200 };

    assert.equal(room.reserveSlot(whiteUser), "w");
    assert.equal(room.reserveSlot(blackUser), "b");

    const sWhite = createMockSocket("sock-w1");
    const sBlack = createMockSocket("sock-b1");
    const sSpec = createMockSocket("sock-spec");

    assert.equal(room.joinGameSocket(sWhite, whiteUser), "w");
    assert.equal(room.state, "waiting");

    assert.equal(room.joinGameSocket(sBlack, blackUser), "b");
    assert.equal(room.state, "playing");

    // Reconnect / page refresh with same uid rebinds socketId without becoming spectator
    const sWhiteRefresh = createMockSocket("sock-w2");
    room.white.socketId = null;
    assert.equal(room.joinGameSocket(sWhiteRefresh, whiteUser), "w");
    assert.equal(room.white.socketId, "sock-w2");

    // Third user becomes spectator
    assert.equal(room.joinGameSocket(sSpec, { uid: "u-spec", displayName: "Carol" }), null);
    assert.ok(sSpec.emitted.some((e) => e.event === "spectatorRole"));

    room.timer.pause();
  });

  it("plays Scholar's Mate, detects ECO opening, and ends with checkmate", async () => {
    const io = createMockIo();
    const room = new Room("room-mate", io, { timeControlSeconds: 300, skipPersistence: true });
    const sWhite = createMockSocket("sw");
    const sBlack = createMockSocket("sb");

    room.joinGameSocket(sWhite, { uid: "w1", displayName: "White" });
    room.joinGameSocket(sBlack, { uid: "b1", displayName: "Black" });

    // Reject out-of-turn move
    room.handleMove(sBlack, { from: "e7", to: "e5" });
    assert.ok(sBlack.emitted.some((e) => e.event === "errorMessage" && e.payload.includes("turn")));

    // Reject illegal move
    room.handleMove(sWhite, { from: "e2", to: "e5" });
    assert.ok(sWhite.emitted.some((e) => e.event === "errorMessage" && e.payload.includes("Illegal")));

    room.handleMove(sWhite, { from: "e2", to: "e4" });
    room.handleMove(sBlack, { from: "e7", to: "e5" });
    room.handleMove(sWhite, { from: "d1", to: "h5" });
    room.handleMove(sBlack, { from: "b8", to: "c6" });
    room.handleMove(sWhite, { from: "f1", to: "c4" });
    room.handleMove(sBlack, { from: "g8", to: "f6" });
    room.handleMove(sWhite, { from: "h5", to: "f7" });

    // Allow async _endGame to settle
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(room.state, "ended");
    assert.ok(room.opening && room.opening.includes("C20"));
    const statusEvt = io.events.find((e) => e.event === "gameStatus" && e.payload.type === "checkmate");
    assert.ok(statusEvt);
    assert.equal(statusEvt.payload.winner, "White");
  });

  it("handles draw offer, decline, accept, resign, and rematch with color swap", async () => {
    const io = createMockIo();
    const room = new Room("room-draw", io, { timeControlSeconds: 300, skipPersistence: true });
    const sWhite = createMockSocket("sw");
    const sBlack = createMockSocket("sb");

    room.joinGameSocket(sWhite, { uid: "w1", displayName: "Alice" });
    room.joinGameSocket(sBlack, { uid: "b1", displayName: "Bob" });

    room.handleDrawOffer(sWhite);
    assert.equal(room.drawOfferBy, "w");

    room.handleDrawResponse(sBlack, false);
    assert.equal(room.drawOfferBy, null);
    assert.ok(io.events.some((e) => e.target === "sw" && e.event === "drawDeclined"));

    room.handleDrawOffer(sWhite);
    room.handleDrawResponse(sBlack, true);
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(room.state, "ended");
    const drawEvt = io.events.find((e) => e.event === "gameStatus" && e.payload.type === "draw");
    assert.ok(drawEvt);

    // Rematch swaps colors once both players request
    room.handleRematch(sWhite);
    assert.equal(room.state, "ended");
    room.handleRematch(sBlack);
    assert.equal(room.state, "playing");
    assert.equal(room.white.uid, "b1");
    assert.equal(room.black.uid, "w1");

    // Resign by new White (Bob) gives Black (Alice) the win
    room.handleResign(sBlack);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(room.state, "ended");
    const resignEvt = io.events.find((e) => e.event === "gameStatus" && e.payload.type === "resign");
    assert.ok(resignEvt);
    assert.equal(resignEvt.payload.winner, "Alice");
  });

  it("enforces AI room authorization for aiMove", () => {
    const io = createMockIo();
    const room = new Room("room-ai", io, { timeControlSeconds: 0, isAI: true, aiDifficulty: 8 });
    const sHuman = createMockSocket("s-human");
    const sOther = createMockSocket("s-other");

    room.joinGameSocket(sHuman, { uid: "u-human", displayName: "Human" });
    assert.equal(room.state, "playing");

    room.handleMove(sHuman, { from: "e2", to: "e4" });

    // Unauthorized socket cannot submit aiMove
    room.handleMove(sOther, { from: "e7", to: "e5" }, { asAI: true });
    assert.ok(sOther.emitted.some((e) => e.event === "errorMessage" && e.payload.includes("Unauthorized")));

    // Owner socket can submit aiMove on Black's turn
    room.handleMove(sHuman, { from: "e7", to: "e5" }, { asAI: true });
    assert.equal(room.chess.history().length, 2);
  });

  it("includes moves and lastMove in _meta(), handles quick-refresh rebind, and keeps single-player reset waiting", () => {
    const socketsMap = new Map();
    const io = {
      sockets: { sockets: socketsMap },
      to() {
        return { emit() {} };
      },
    };
    const room = new Room("room-sync", io, { timeControlSeconds: 0 });
    const whiteUser = { uid: "u-w", displayName: "Alice" };
    const blackUser = { uid: "u-b", displayName: "Bob" };

    const sw1 = createMockSocket("sw1");
    const sb1 = createMockSocket("sb1");
    socketsMap.set("sw1", { connected: true });
    socketsMap.set("sb1", { connected: true });

    room.joinGameSocket(sw1, whiteUser);
    room.joinGameSocket(sb1, blackUser);
    room.handleMove(sw1, { from: "e2", to: "e4" });
    room.handleMove(sb1, { from: "e7", to: "e5" });

    const meta = room._meta();
    assert.deepEqual(meta.moves, ["e4", "e5"]);
    assert.deepEqual(meta.lastMove, { from: "e7", to: "e5" });

    // Simulate quick refresh where sw1 became disconnected before disconnect event fired
    socketsMap.set("sw1", { connected: false });
    const sw2 = createMockSocket("sw2");
    socketsMap.set("sw2", { connected: true });
    assert.equal(room.joinGameSocket(sw2, whiteUser), "w");
    assert.equal(room.white.socketId, "sw2");

    // Single-player reset keeps state 'waiting' if Black is missing
    room.black.socketId = null;
    room._resetForRematch(false);
    assert.equal(room.state, "waiting");
    assert.deepEqual(room._meta().moves, []);
    assert.equal(room._meta().lastMove, null);
  });

  it("handles en passant and auto-promotes pawn to queen", () => {
    const io = createMockIo();
    const room = new Room("room-special", io, { timeControlSeconds: 0 });
    const sw = createMockSocket("sw");
    const sb = createMockSocket("sb");
    room.joinGameSocket(sw, { uid: "w", displayName: "W" });
    room.joinGameSocket(sb, { uid: "b", displayName: "B" });

    // En passant: 1. e4 a6 2. e5 d5 3. exd6
    room.handleMove(sw, { from: "e2", to: "e4" });
    room.handleMove(sb, { from: "a7", to: "a6" });
    room.handleMove(sw, { from: "e4", to: "e5" });
    room.handleMove(sb, { from: "d7", to: "d5" });
    room.handleMove(sw, { from: "e5", to: "d6" });
    assert.ok(!room.chess.get("d5"));
    assert.equal(room.chess.get("d6")?.type, "p");

    // Auto-promote to queen: 3... a5 4. dxc7 a4 5. cxb8 (auto q)
    room.handleMove(sb, { from: "a6", to: "a5" });
    room.handleMove(sw, { from: "d6", to: "c7" });
    room.handleMove(sb, { from: "a5", to: "a4" });
    room.handleMove(sw, { from: "c7", to: "b8" });
    assert.equal(room.chess.get("b8")?.type, "q");
  });
});

describe("Magnus Coach helpers", () => {
  it("detects opening from FEN and generates grounded local coaching", () => {
    const ruyFen = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";
    const opening = detectOpeningFromFen(ruyFen);
    assert.ok(opening && opening.includes("Ruy Lopez"));

    const msg = generateLocalCoachReply({
      yourMove: "Bc4",
      bestMove: "Bb5",
      magnusMove: "Nf6",
      classification: "Inaccuracy",
      cpLoss: 55,
      opening,
    });
    assert.ok(msg.includes("Bc4") && msg.includes("Bb5") && msg.includes("Nf6"));
  });

  it("supports Indonesian (id) and Indoglish (id-en) local coaching with safe fallback", () => {
    assert.equal(normalizeCoachLanguage("id"), "id");
    assert.equal(normalizeCoachLanguage("id-en"), "id-en");
    assert.equal(normalizeCoachLanguage("fr"), "en");

    const idMsg = generateLocalCoachReply({
      yourMove: "Qh5",
      bestMove: "Nf3",
      magnusMove: "Nc6",
      classification: "Blunder",
      cpLoss: 240,
      language: "id",
    });
    assert.ok(idMsg.includes("Hati-hati") && idMsg.includes("Nf3") && idMsg.includes("Nc6"));

    const mixMsg = generateLocalCoachReply({
      yourMove: "Nf3",
      magnusMove: "d6",
      classification: "Best",
      cpLoss: 0,
      language: "id-en",
      studentColor: "Black",
    });
    assert.ok(mixMsg.includes("Tajam banget") && mixMsg.includes("Nf3") && mixMsg.includes("d6"));
  });
});

describe("Security & edge-case guards", () => {
  it("rejects malformed/null moves and marks 0-move resign as aborted", async () => {
    const io = createMockIo();
    const room = new Room("room-sec", io, { timeControlSeconds: 0 });
    const sw = createMockSocket("sw");
    const sb = createMockSocket("sb");
    room.joinGameSocket(sw, { uid: "w", displayName: "W" });
    room.joinGameSocket(sb, { uid: "b", displayName: "B" });

    room.handleMove(sw, null);
    room.handleMove(sw, { from: 123, to: 456 });
    room.handleMove(sw, { from: "e2", to: "e4", promotion: "k" });
    assert.equal(sw.emitted.filter((e) => e.event === "errorMessage").length, 3);

    room.handleResign(sw);
    await new Promise((r) => setTimeout(r, 20));
    const endEvt = io.events.find((e) => e.event === "gameStatus" && e.payload.type === "resign");
    assert.equal(endEvt.payload.aborted, true);
    assert.equal(endEvt.payload.gameId, null);
    assert.equal(endEvt.payload.eloChange, null);
    room.dispose();
    rooms.delete(room.id);
  });

  it("handles null socket payloads, blocks guest room joins, and prevents self-matching", () => {
    let connHandler = null;
    const mockIo = {
      use() {},
      on(evt, fn) {
        if (evt === "connection") connHandler = fn;
      },
      to() {
        return { emit() {} };
      },
      sockets: { sockets: new Map() },
    };
    initSocketHandlers(mockIo);

    const makeSocket = (id, user = null) => {
      const handlers = {};
      const sock = createMockSocket(id);
      sock.user = user;
      sock.on = (e, fn) => { handlers[e] = fn; };
      sock.emitHandler = (e, arg) => handlers[e]?.(arg);
      connHandler(sock);
      return sock;
    };

    // Unauthenticated guest cannot crash handlers with null or join private rooms
    const guest = makeSocket("g1", null);
    assert.doesNotThrow(() => {
      guest.emitHandler("quickMatch", null);
      guest.emitHandler("createRoom", null);
      guest.emitHandler("createAIGame", null);
      guest.emitHandler("joinRoom", null);
      guest.emitHandler("respondDraw", null);
    });
    guest.emitHandler("joinRoom", { roomId: "some-private-room" });
    assert.ok(guest.emitted.some((e) => e.event === "errorMessage" && e.payload.includes("Authentication")));

    // Authenticated user in two tabs cannot match against self in quickMatch
    const alice1 = makeSocket("a1", { uid: "alice-uid", displayName: "Alice", rating: 1200 });
    const alice2 = makeSocket("a2", { uid: "alice-uid", displayName: "Alice", rating: 1200 });
    alice1.emitHandler("quickMatch", { timeControl: 300 });
    alice2.emitHandler("quickMatch", { timeControl: 300 });
    assert.ok(!alice2.emitted.some((e) => e.event === "matched"));
    assert.ok(alice2.emitted.some((e) => e.event === "waitingForOpponent"));

    alice1.emitHandler("disconnect");
    alice2.emitHandler("disconnect");
    guest.emitHandler("disconnect");
  });

  it("creates 6-char friend rooms with setup presets, hostColor, and allows guest joins", () => {
    let connHandler = null;
    const mockIo = {
      use() {},
      on(evt, fn) {
        if (evt === "connection") connHandler = fn;
      },
      to() {
        return { emit() {} };
      },
      sockets: { sockets: new Map() },
    };
    initSocketHandlers(mockIo);

    const makeSocket = (id, user = null, guestName = null) => {
      const handlers = {};
      const sock = createMockSocket(id);
      sock.user = user;
      sock.guestName = guestName;
      sock.on = (e, fn) => { handlers[e] = fn; };
      sock.emitHandler = (e, arg) => handlers[e]?.(arg);
      connHandler(sock);
      return sock;
    };

    const host = makeSocket("h1", { uid: "host-uid", displayName: "Amal", rating: 1300 });
    host.emitHandler("createRoom", { timeControl: 300, setupKey: "najdorf", hostColor: "b" });
    const created = host.emitted.find((e) => e.event === "roomCreated");
    assert.ok(created && /^[A-Z0-9]{6}$/.test(created.payload.roomId));

    const code = created.payload.roomId;
    const createdRoom = rooms.get(code);
    assert.equal(createdRoom.allowGuest, true);
    assert.equal(createdRoom.basePly, 10);
    assert.equal(createdRoom.opening, "Sicilian Defense: Najdorf");
    assert.equal(createdRoom.black?.uid, "host-uid");

    // Friend joins as casual guest using lowercase code
    const friend = makeSocket("f1", null, "Sarah");
    friend.emitHandler("joinRoom", { roomId: code.toLowerCase() });
    assert.ok(friend.emitted.some((e) => e.event === "playerRole" && e.payload === "w"));

    host.emitHandler("joinRoom", { roomId: code });
    assert.ok(host.emitted.some((e) => e.event === "playerRole" && e.payload === "b"));
    assert.equal(createdRoom.state, "playing");

    createdRoom.dispose();
    rooms.delete(code);

    // Named AI personas & unique random code check
    host.emitHandler("createRoom", { timeControl: 600 });
    const created2 = host.emitted.filter((e) => e.event === "roomCreated").map((e) => e.payload.roomId);
    assert.equal(created2.length, 2);
    assert.notEqual(created2[0], created2[1]);
    rooms.get(created2[1])?.dispose();
    rooms.delete(created2[1]);

    const aiRoom = new Room("ai-named", mockIo, { isAI: true, aiDifficulty: 20 });
    assert.equal(aiRoom.black.displayName, "Master Ammar · Final Boss");
    const aiWarmup = new Room("ai-warm", mockIo, { isAI: true, aiDifficulty: 4 });
    assert.equal(aiWarmup.black.displayName, "Master Ammar · Warmup");
    aiRoom.dispose();
    aiWarmup.dispose();
  });

  it("supports createAIGame with setupKey, hostColor='b', AI White moves, and rematch side swap", async () => {
    let connHandler = null;
    const ioEvents = [];
    const mockIo = {
      use() {},
      on(evt, fn) {
        if (evt === "connection") connHandler = fn;
      },
      to(target) {
        return {
          emit(event, payload) {
            ioEvents.push({ target, event, payload });
          },
        };
      },
      sockets: { sockets: new Map() },
    };
    initSocketHandlers(mockIo);

    const handlers = {};
    const player = createMockSocket("ai-host-1");
    player.user = { uid: "human-ai-uid", displayName: "Amal", rating: 850 };
    player.guestName = null;
    player.on = (e, fn) => { handlers[e] = fn; };
    connHandler(player);

    handlers.createAIGame({ difficulty: 16, setupKey: "lucena", hostColor: "b" });
    const matched = player.emitted.find((e) => e.event === "matched");
    assert.ok(matched?.payload?.roomId);

    const room = rooms.get(matched.payload.roomId);
    assert.equal(room.isAI, true);
    assert.equal(room.aiColor, "w");
    assert.equal(room.white?.socketId, "AI");
    assert.equal(room.black?.uid, "human-ai-uid");
    assert.equal(room.opening, "Endgame: Lucena Bridge");
    assert.ok(room.startFen);

    handlers.joinRoom({ roomId: room.id });
    assert.ok(player.emitted.some((e) => e.event === "playerRole" && e.payload === "b"));
    assert.equal(room.state, "playing");

    // White (AI) moves first in Lucena FEN ("4K3/4P1k1/8/8/8/8/3r4/5R2 w - - 0 1")
    await room.handleMove(player, { from: "f1", to: "f4" }, { asAI: true });
    assert.equal(room.chess.turn(), "b");

    // Human (Black) responds
    await room.handleMove(player, { from: "d2", to: "d6" });
    assert.equal(room.chess.turn(), "w");

    // End game cleanly and rematch -> swaps AI & human sides cleanly
    room.skipPersistence = true;
    await room.handleResign(player);
    assert.equal(room.state, "ended");

    room.handleRematch(player);
    assert.equal(room.aiColor, "b");
    assert.equal(room.black?.socketId, "AI");
    assert.equal(room.white?.uid, "human-ai-uid");
    assert.ok(ioEvents.some((e) => e.target === player.id && e.event === "playerRole" && e.payload === "w"));
    assert.ok(ioEvents.some((e) => e.target === room.id && e.event === "gameStart" && e.payload?.aiColor === "b"));

    room.dispose();
    rooms.delete(room.id);
  });
});
