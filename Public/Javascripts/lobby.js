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
  const avatarEl = document.getElementById("user-avatar");
  const avatarFallbackEl = document.getElementById("user-avatar-fallback");
  const modalAvatarEl = document.getElementById("profile-modal-avatar");
  const modalFallbackEl = document.getElementById("profile-modal-fallback");
  const vipBadge = document.getElementById("vip-crown-badge");
  const initialLetter = (user.displayName || user.email || "P").trim()[0]?.toUpperCase() || "P";

  if (userNameEl) userNameEl.textContent = user.displayName;
  if (userEmailEl) userEmailEl.textContent = user.email || "";
  if (avatarFallbackEl) avatarFallbackEl.textContent = initialLetter;
  if (modalFallbackEl) modalFallbackEl.textContent = initialLetter;
  vipBadge?.classList.toggle("hidden", !user.isVip);

  if (user.photoURL) {
    if (avatarEl) {
      avatarEl.src = user.photoURL;
      avatarEl.classList.remove("hidden");
    }
    avatarFallbackEl?.classList.add("hidden");
    if (modalAvatarEl) {
      modalAvatarEl.src = user.photoURL;
      modalAvatarEl.classList.remove("hidden");
    }
    modalFallbackEl?.classList.add("hidden");
  }

  initNameAndVipControls(user);
  initMatchmakingSocket();

  try {
    const profile = await window.getUserStats(user.uid);
    if (profile?.stats) {
      const s = profile.stats;
      const rating = s.rating ?? 0;
      const wins = s.wins ?? 0;
      const losses = s.losses ?? 0;
      const draws = s.draws ?? 0;
      document.getElementById("stat-rating").textContent = rating;
      document.getElementById("stat-wins").textContent = wins;
      document.getElementById("stat-losses").textContent = losses;
      document.getElementById("stat-draws").textContent = draws;
      document.getElementById("games-played-badge").textContent = `${s.gamesPlayed ?? 0} played`;
      const pRating = document.getElementById("profile-stat-rating");
      const pWins = document.getElementById("profile-stat-wins");
      const pLosses = document.getElementById("profile-stat-losses");
      const pDraws = document.getElementById("profile-stat-draws");
      if (pRating) pRating.textContent = rating;
      if (pWins) pWins.textContent = wins;
      if (pLosses) pLosses.textContent = losses;
      if (pDraws) pDraws.textContent = draws;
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

  socket.on("roomCreated", async ({ roomId }) => {
    const inviteUrl = `${window.location.origin}/game/${roomId}`;
    try {
      await navigator.clipboard?.writeText(inviteUrl);
    } catch {
      // Clipboard may require direct gesture on some mobile browsers; /game/:roomId handles backup copy
    }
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
  const menuBtn = document.getElementById("btn-profile-menu");
  const dropdown = document.getElementById("profile-dropdown");
  const menuProfile = document.getElementById("menu-open-profile");
  const menuSignOut = document.getElementById("menu-open-signout");

  const profileModal = document.getElementById("profile-modal");
  const closeProfileBtn = document.getElementById("btn-close-profile-modal");
  const signoutModal = document.getElementById("signout-modal");
  const closeSignoutBtn = document.getElementById("btn-close-signout-modal");
  const cancelSignoutBtn = document.getElementById("btn-cancel-signout");
  const confirmSignoutBtn = document.getElementById("btn-confirm-signout");

  const nameInput = document.getElementById("display-name-input");
  const saveBtn = document.getElementById("btn-save-name");
  const nameStatus = document.getElementById("name-save-status");
  const vipBox = document.getElementById("vip-phrase-box");
  const vipInput = document.getElementById("vip-phrase-input");
  const vipBtn = document.getElementById("btn-verify-vip");
  const vipStatus = document.getElementById("vip-phrase-status");
  const vipBadge = document.getElementById("vip-crown-badge");
  const userNameEl = document.getElementById("user-name");

  const isAmalName = (val) => /\bamal\b/i.test(String(val || "").trim());
  const syncVipBoxVisibility = () => {
    const curName = nameInput?.value || user.displayName;
    const shouldShow = !window.__isVip && (isAmalName(curName) || isAmalName(user.displayName));
    vipBox?.classList.toggle("hidden", !shouldShow);
  };

  const setDropdownOpen = (open) => {
    if (!dropdown || !menuBtn) return;
    dropdown.classList.toggle("hidden", !open);
    menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
  };

  const openProfileModal = () => {
    setDropdownOpen(false);
    signoutModal?.classList.add("hidden");
    if (nameInput) nameInput.value = window.__currentUser?.displayName || user.displayName || "";
    nameStatus?.classList.add("hidden");
    vipStatus?.classList.add("hidden");
    syncVipBoxVisibility();
    profileModal?.classList.remove("hidden");
  };

  const closeProfileModal = () => {
    localStorage.setItem(`chess_name_confirmed_${user.uid}`, "1");
    profileModal?.classList.add("hidden");
  };

  const openSignoutModal = () => {
    setDropdownOpen(false);
    profileModal?.classList.add("hidden");
    signoutModal?.classList.remove("hidden");
  };

  const closeSignoutModal = () => {
    signoutModal?.classList.add("hidden");
  };

  menuBtn?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const isClosed = dropdown?.classList.contains("hidden");
    setDropdownOpen(!!isClosed);
  });

  document.addEventListener("click", (ev) => {
    if (!dropdown?.classList.contains("hidden") && !ev.target.closest("#user-header")) {
      setDropdownOpen(false);
    }
  });

  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      setDropdownOpen(false);
      closeProfileModal();
      closeSignoutModal();
    }
  });

  menuProfile?.addEventListener("click", openProfileModal);
  menuSignOut?.addEventListener("click", openSignoutModal);

  closeProfileBtn?.addEventListener("click", closeProfileModal);
  profileModal?.addEventListener("click", (ev) => {
    if (ev.target === profileModal) closeProfileModal();
  });

  closeSignoutBtn?.addEventListener("click", closeSignoutModal);
  cancelSignoutBtn?.addEventListener("click", closeSignoutModal);
  signoutModal?.addEventListener("click", (ev) => {
    if (ev.target === signoutModal) closeSignoutModal();
  });
  confirmSignoutBtn?.addEventListener("click", () => {
    confirmSignoutBtn.disabled = true;
    window.signOutUser?.();
  });

  if (nameInput) {
    nameInput.value = user.displayName || "";
    nameInput.addEventListener("input", syncVipBoxVisibility);
  }

  const alreadyConfirmed = localStorage.getItem(`chess_name_confirmed_${user.uid}`) === "1";
  if (!alreadyConfirmed || user.isNewProfile || (!window.__isVip && isAmalName(user.displayName))) {
    openProfileModal();
  }

  const saveName = async () => {
    const nextName = nameInput?.value.trim();
    if (!nextName) return;
    saveBtn.disabled = true;
    try {
      const saved = await window.updateDisplayName(nextName);
      if (userNameEl) userNameEl.textContent = saved;
      const letter = saved[0]?.toUpperCase() || "P";
      const fb1 = document.getElementById("user-avatar-fallback");
      const fb2 = document.getElementById("profile-modal-fallback");
      if (fb1) fb1.textContent = letter;
      if (fb2) fb2.textContent = letter;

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
      if (!vipBox?.classList.contains("hidden")) {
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
  nameInput?.addEventListener("keydown", (e) => {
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
