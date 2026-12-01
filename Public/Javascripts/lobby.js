let socket = null;
let isSearchingMatch = false;

// Wire segmented pills <-> hidden selects + mobile tabs
(function initLobbyControls() {
  const tcSelect = document.getElementById("time-control-select");
  document.querySelectorAll("#tc-pills [data-tc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (tcSelect) tcSelect.value = btn.dataset.tc;
      document.querySelectorAll("#tc-pills [data-tc]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });

  const aiSelect = document.getElementById("ai-difficulty-select");
  document.querySelectorAll("#ai-pills [data-ai]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (aiSelect) aiSelect.value = btn.dataset.ai;
      document.querySelectorAll("#ai-pills [data-ai]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });

  const playPanel = document.getElementById("panel-play");
  const histPanel = document.getElementById("panel-history");
  const tabPlay = document.getElementById("nav-tab-play");
  const tabHist = document.getElementById("nav-tab-history");

  function setMobileTab(tab) {
    if (!playPanel || !histPanel) return;
    const isPlay = tab === "play";
    playPanel.classList.toggle("hidden", !isPlay);
    histPanel.classList.toggle("hidden", isPlay);
    tabPlay?.classList.toggle("text-[#81b64c]", isPlay);
    tabPlay?.classList.toggle("text-[#8c929c]", !isPlay);
    tabHist?.classList.toggle("text-[#81b64c]", !isPlay);
    tabHist?.classList.toggle("text-[#8c929c]", isPlay);
  }

  tabPlay?.addEventListener("click", () => setMobileTab("play"));
  tabHist?.addEventListener("click", () => setMobileTab("history"));
})();

function showLobbyAlert(msg) {
  const el = document.getElementById("lobby-alert");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 5000);
}

function resetQuickMatchButton() {
  isSearchingMatch = false;
  const quickMatchBtn = document.getElementById("btn-quick-match");
  if (!quickMatchBtn) return;
  quickMatchBtn.textContent = "Find Opponent";
  quickMatchBtn.classList.remove("bg-[#d4a345]", "text-[#111214]");
  quickMatchBtn.classList.add("bg-[#6b993f]", "hover:bg-[#77a947]", "text-white");
}

window.addEventListener("authReady", async (e) => {
  const user = e.detail;

  const userNameEl = document.getElementById("user-name");
  const userEmailEl = document.getElementById("user-email");
  const userMetaEl = document.getElementById("user-meta");
  const avatarEl = document.getElementById("user-avatar");
  const vipBadge = document.getElementById("vip-crown-badge");

  if (userNameEl) userNameEl.textContent = user.displayName;
  if (userEmailEl) userEmailEl.textContent = user.email || "";
  userMetaEl?.classList.remove("hidden");
  vipBadge?.classList.toggle("hidden", !user.isVip);

  if (user.photoURL && avatarEl) {
    avatarEl.src = user.photoURL;
    avatarEl.classList.remove("hidden");
  }

  initNameAndVipControls(user);
  initMatchmakingSocket();

  try {
    const profile = await window.getUserStats(user.uid);
    if (profile?.stats) {
      const s = profile.stats;
      document.getElementById("stat-rating").textContent = s.rating ?? 1200;
      document.getElementById("stat-wins").textContent = s.wins ?? 0;
      document.getElementById("stat-losses").textContent = s.losses ?? 0;
      document.getElementById("stat-draws").textContent = s.draws ?? 0;
      document.getElementById("games-played-badge").textContent = `${s.gamesPlayed ?? 0} played`;
    }
  } catch (err) {
    console.error("[Lobby] Failed to load stats:", err);
  }

  try {
    const games = await window.getRecentGames(user.uid, 10);
    renderRecentGames(games, user.uid);
  } catch (err) {
    console.error("[Lobby] Failed to load recent games:", err);
    const container = document.getElementById("recent-games");
    container.innerHTML = "";
    const msg = document.createElement("p");
    msg.className = "text-[#8c929c] text-xs text-center py-6";
    msg.textContent = "Unable to load games right now.";
    container.appendChild(msg);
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
      quickMatchBtn.textContent = "Searching for opponent — Cancel";
      quickMatchBtn.classList.remove("bg-[#6b993f]", "hover:bg-[#77a947]");
      quickMatchBtn.classList.add("bg-[#d4a345]", "text-[#111214]");
    }
  });

  socket.on("roomCreated", ({ roomId }) => {
    window.location.href = `/game/${roomId}`;
  });

  socket.on("errorMessage", (msg) => {
    resetQuickMatchButton();
    showLobbyAlert(msg);
  });

  quickMatchBtn?.addEventListener("click", () => {
    if (isSearchingMatch) {
      socket.emit("cancelQuickMatch");
      resetQuickMatchButton();
      return;
    }
    const tc = Number(document.getElementById("time-control-select")?.value || 600);
    socket.emit("quickMatch", { timeControl: tc });
  });

  document.getElementById("btn-vs-ai")?.addEventListener("click", () => {
    if (isSearchingMatch) {
      socket.emit("cancelQuickMatch");
      resetQuickMatchButton();
    }
    const difficulty = Number(document.getElementById("ai-difficulty-select")?.value || 12);
    socket.emit("createAIGame", { difficulty });
  });

  document.getElementById("btn-friend")?.addEventListener("click", () => {
    if (isSearchingMatch) {
      socket.emit("cancelQuickMatch");
      resetQuickMatchButton();
    }
    const tc = Number(document.getElementById("time-control-select")?.value || 600);
    const setupKey = document.getElementById("pvp-setup-select")?.value || "standard";
    const hostColor = document.getElementById("pvp-side-select")?.value || "random";
    socket.emit("createRoom", { timeControl: tc, setupKey, hostColor });
  });

  const joinInput = document.getElementById("join-code-input");
  const handleJoinCode = () => {
    const code = joinInput?.value?.trim().toUpperCase();
    if (!code || code.length < 4) {
      showLobbyAlert("Enter a valid 6-character room code.");
      return;
    }
    window.location.href = `/game/${encodeURIComponent(code)}`;
  };
  document.getElementById("btn-join-code")?.addEventListener("click", handleJoinCode);
  joinInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleJoinCode();
  });
}

function initNameAndVipControls(user) {
  const card = document.getElementById("name-setup-card");
  const nameInput = document.getElementById("display-name-input");
  const saveBtn = document.getElementById("btn-save-name");
  const closeBtn = document.getElementById("btn-close-name-card");
  const editBtn = document.getElementById("btn-edit-name");
  const nameStatus = document.getElementById("name-save-status");
  const vipBox = document.getElementById("vip-phrase-box");
  const vipInput = document.getElementById("vip-phrase-input");
  const vipBtn = document.getElementById("btn-verify-vip");
  const vipStatus = document.getElementById("vip-phrase-status");
  const vipBadge = document.getElementById("vip-crown-badge");
  const userNameEl = document.getElementById("user-name");

  if (!card || !nameInput) return;

  const isAmalName = (val) => /\bamal\b/i.test(String(val || "").trim());
  const syncVipBoxVisibility = () => {
    const shouldShow = !window.__isVip && (isAmalName(nameInput.value) || isAmalName(user.displayName));
    vipBox?.classList.toggle("hidden", !shouldShow);
  };

  nameInput.value = user.displayName || "";
  const alreadyConfirmed = localStorage.getItem(`chess_name_confirmed_${user.uid}`) === "1";
  if (!alreadyConfirmed || user.isNewProfile || (!window.__isVip && isAmalName(user.displayName))) {
    card.classList.remove("hidden");
  }
  syncVipBoxVisibility();

  editBtn?.addEventListener("click", () => {
    card.classList.toggle("hidden");
    nameInput.value = window.__currentUser?.displayName || user.displayName || "";
    syncVipBoxVisibility();
    if (!card.classList.contains("hidden")) nameInput.focus();
  });

  closeBtn?.addEventListener("click", () => {
    localStorage.setItem(`chess_name_confirmed_${user.uid}`, "1");
    card.classList.add("hidden");
  });

  nameInput.addEventListener("input", syncVipBoxVisibility);

  const saveName = async () => {
    const nextName = nameInput.value.trim();
    if (!nextName) return;
    saveBtn.disabled = true;
    try {
      const saved = await window.updateDisplayName(nextName);
      if (userNameEl) userNameEl.textContent = saved;
      if (nameStatus) {
        nameStatus.textContent = `Saved as "${saved}".`;
        nameStatus.className = "text-[11px] font-medium text-[#81b64c]";
        nameStatus.classList.remove("hidden");
      }
      syncVipBoxVisibility();
      if (socket) {
        socket.disconnect();
        socket = null;
        initMatchmakingSocket();
      }
      if (vipBox?.classList.contains("hidden")) {
        setTimeout(() => card.classList.add("hidden"), 900);
      } else {
        vipInput?.focus();
      }
    } catch (err) {
      if (nameStatus) {
        nameStatus.textContent = err.message || "Could not save name.";
        nameStatus.className = "text-[11px] font-medium text-[#fca5a5]";
        nameStatus.classList.remove("hidden");
      }
    } finally {
      saveBtn.disabled = false;
    }
  };

  saveBtn?.addEventListener("click", saveName);
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") saveName();
  });

  const submitVipPhrase = async () => {
    const phrase = vipInput?.value || "";
    if (!phrase.trim()) return;
    vipBtn.disabled = true;
    try {
      await window.verifyVipPhrase(phrase);
      vipBadge?.classList.remove("hidden");
      if (vipStatus) {
        vipStatus.textContent = "VIP recognized — celebrations unlocked for every win, my Amal.";
        vipStatus.className = "text-[11px] font-semibold text-[#d4a345]";
        vipStatus.classList.remove("hidden");
      }
      if (socket) {
        socket.disconnect();
        socket = null;
        initMatchmakingSocket();
      }
      setTimeout(() => {
        vipBox?.classList.add("hidden");
        card.classList.add("hidden");
      }, 1500);
    } catch (err) {
      if (vipStatus) {
        vipStatus.textContent = err.message || "Not quite — try again.";
        vipStatus.className = "text-[11px] font-medium text-[#fca5a5]";
        vipStatus.classList.remove("hidden");
      }
    } finally {
      vipBtn.disabled = false;
    }
  };

  vipBtn?.addEventListener("click", submitVipPhrase);
  vipInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitVipPhrase();
  });
}

function renderRecentGames(games, myUid) {
  const container = document.getElementById("recent-games");
  container.innerHTML = "";

  if (!games.length) {
    const empty = document.createElement("p");
    empty.className = "text-[#8c929c] text-xs text-center py-8";
    empty.textContent = "No saved matches yet. Complete a ranked or bot match to see it here.";
    container.appendChild(empty);
    return;
  }

  for (const g of games) {
    const iWasWhite = g.white?.uid === myUid;
    const myColor = iWasWhite ? "White" : "Black";
    const opponent = iWasWhite ? g.black?.displayName : g.white?.displayName;
    const won = g.result === (iWasWhite ? "white" : "black");
    const drew = g.result === "draw";
    const resultText = drew ? "Draw" : won ? "Won" : "Lost";
    const resultColor = drew
      ? "text-[#8c929c]"
      : won
        ? "text-[#81b64c]"
        : "text-[#d94f4f]";

    const link = document.createElement("a");
    link.href = `/review/${encodeURIComponent(g.id)}`;
    link.className = "flex items-center justify-between py-3 px-2 hover:bg-[#202327] transition min-h-[52px]";

    const left = document.createElement("div");
    left.className = "min-w-0 pr-3";

    const oppEl = document.createElement("div");
    oppEl.className = "font-semibold text-sm text-[#edeae4] truncate";
    oppEl.textContent = opponent ?? "Opponent";

    const metaEl = document.createElement("div");
    metaEl.className = "text-[11px] text-[#8c929c] truncate";
    const colorSpan = document.createElement("span");
    colorSpan.textContent = myColor;
    metaEl.appendChild(colorSpan);

    if (g.opening) {
      metaEl.appendChild(document.createTextNode(" · "));
      const opSpan = document.createElement("span");
      opSpan.className = "text-[#d4a345]";
      opSpan.textContent = g.opening;
      metaEl.appendChild(opSpan);
    }

    left.appendChild(oppEl);
    left.appendChild(metaEl);

    const right = document.createElement("div");
    right.className = "text-right shrink-0";

    const resSpan = document.createElement("span");
    resSpan.className = `font-bold text-xs uppercase tracking-wider ${resultColor}`;
    resSpan.textContent = resultText;

    const reasonDiv = document.createElement("div");
    reasonDiv.className = "text-[11px] text-[#8c929c]";
    reasonDiv.textContent = g.resultReason ?? "";

    right.appendChild(resSpan);
    right.appendChild(reasonDiv);

    link.appendChild(left);
    link.appendChild(right);
    container.appendChild(link);
  }
}
