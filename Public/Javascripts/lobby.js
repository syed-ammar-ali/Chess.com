let socket = null;
let isSearchingMatch = false;

window.addEventListener("authReady", async (e) => {
  const user = e.detail;

  const userNameEl = document.getElementById("user-name");
  const userEmailEl = document.getElementById("user-email");
  const userMetaEl = document.getElementById("user-meta");
  const avatarEl = document.getElementById("user-avatar");

  if (userNameEl) userNameEl.textContent = user.displayName;
  if (userEmailEl) userEmailEl.textContent = user.email || "";
  userMetaEl?.classList.remove("hidden");

  if (user.photoURL && avatarEl) {
    avatarEl.src = user.photoURL;
    avatarEl.classList.remove("hidden");
  }

  initMatchmakingSocket();

  try {
    const profile = await window.getUserStats(user.uid);
    if (profile?.stats) {
      const s = profile.stats;
      document.getElementById("stat-rating").textContent = s.rating ?? 1200;
      document.getElementById("stat-wins").textContent = s.wins ?? 0;
      document.getElementById("stat-losses").textContent = s.losses ?? 0;
      document.getElementById("stat-draws").textContent = s.draws ?? 0;
      document.getElementById("games-played-badge").textContent = `${s.gamesPlayed ?? 0} games played`;
    }
  } catch (err) {
    console.error("[Lobby] Failed to load stats:", err);
  }

  try {
    const games = await window.getRecentGames(user.uid, 10);
    renderRecentGames(games, user.uid);
  } catch (err) {
    console.error("[Lobby] Failed to load recent games:", err);
    document.getElementById("recent-games").innerHTML =
      '<p class="text-zinc-500 text-sm text-center py-6">Unable to load games right now.</p>';
  }
});

function initMatchmakingSocket() {
  if (socket) return;
  socket = io({ auth: { token: window.__firebaseToken || null } });

  const quickMatchBtn = document.getElementById("btn-quick-match");

  socket.on("matched", ({ roomId }) => {
    window.location.href = `/game/${roomId}`;
  });

  socket.on("waitingForOpponent", () => {
    isSearchingMatch = true;
    if (quickMatchBtn) {
      quickMatchBtn.textContent = "⏳ Searching... (Click to Cancel)";
      quickMatchBtn.classList.replace("bg-emerald-600", "bg-amber-600");
      quickMatchBtn.classList.replace("hover:bg-emerald-500", "hover:bg-amber-500");
    }
  });

  socket.on("roomCreated", ({ roomId }) => {
    window.location.href = `/game/${roomId}`;
  });

  socket.on("errorMessage", (msg) => {
    alert(msg);
  });

  quickMatchBtn?.addEventListener("click", () => {
    if (isSearchingMatch) {
      socket.emit("cancelQuickMatch");
      isSearchingMatch = false;
      quickMatchBtn.textContent = "Find Opponent";
      quickMatchBtn.classList.replace("bg-amber-600", "bg-emerald-600");
      quickMatchBtn.classList.replace("hover:bg-amber-500", "hover:bg-emerald-500");
      return;
    }
    const tc = Number(document.getElementById("time-control-select")?.value || 600);
    socket.emit("quickMatch", { timeControl: tc });
  });

  document.getElementById("btn-vs-ai")?.addEventListener("click", () => {
    const difficulty = Number(document.getElementById("ai-difficulty-select")?.value || 10);
    socket.emit("createAIGame", { difficulty });
  });

  document.getElementById("btn-friend")?.addEventListener("click", () => {
    const tc = Number(document.getElementById("time-control-select")?.value || 600);
    socket.emit("createRoom", { timeControl: tc });
  });
}

function renderRecentGames(games, myUid) {
  const container = document.getElementById("recent-games");
  if (!games.length) {
    container.innerHTML =
      '<p class="text-zinc-500 text-sm text-center py-6">No saved matches yet. Play a game to start building your history!</p>';
    return;
  }

  container.innerHTML = games
    .map((g) => {
      const iWasWhite = g.white?.uid === myUid;
      const myColor = iWasWhite ? "White ♙" : "Black ♟";
      const opponent = iWasWhite ? g.black?.displayName : g.white?.displayName;
      const won = g.result === (iWasWhite ? "white" : "black");
      const drew = g.result === "draw";
      const resultText = drew ? "Draw" : won ? "Won" : "Lost";
      const resultColor = drew
        ? "text-zinc-400"
        : won
          ? "text-emerald-400"
          : "text-rose-400";

      return `
        <a href="/review/${g.id}" class="flex items-center justify-between py-3 border-b border-zinc-800/60 hover:bg-zinc-800/40 px-3 rounded-lg transition">
          <div>
            <span class="font-semibold text-sm text-zinc-100">${opponent ?? "Opponent"}</span>
            <span class="text-zinc-500 text-xs ml-2">${myColor}</span>
            ${g.opening ? `<span class="text-indigo-400 text-xs ml-2">${g.opening}</span>` : ""}
          </div>
          <div class="text-right">
            <span class="font-bold text-sm ${resultColor}">${resultText}</span>
            <div class="text-zinc-500 text-xs">${g.resultReason ?? ""}</div>
          </div>
        </a>
      `;
    })
    .join("");
}
