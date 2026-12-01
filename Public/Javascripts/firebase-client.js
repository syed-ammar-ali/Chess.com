import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const app = initializeApp(window.firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

window.firebaseAuth = auth;
window.firebaseDb = db;
window.firebaseReady = true;

let refreshTimerId = null;

async function refreshToken(user) {
  const token = await user.getIdToken(true);
  window.__firebaseToken = token;
  if (refreshTimerId) clearTimeout(refreshTimerId);
  refreshTimerId = setTimeout(() => {
    if (auth.currentUser) {
      refreshToken(auth.currentUser).catch(() => {});
    }
  }, 55 * 60 * 1000);
  return token;
}

async function syncUserProfile(user) {
  const fallbackName = (user.displayName || user.email?.split("@")[0] || "Player").slice(0, 100);
  const email = user.email;
  const photoURL = user.photoURL || null;

  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);

  if (!snap.exists()) {
    await setDoc(userRef, {
      uid: user.uid,
      displayName: fallbackName,
      email,
      photoURL,
      createdAt: serverTimestamp(),
      stats: { wins: 0, losses: 0, draws: 0, gamesPlayed: 0, rating: 1200 },
    });
    return { displayName: fallbackName, isNewProfile: true };
  }

  const existing = snap.data();
  const resolvedName =
    typeof existing.displayName === "string" && existing.displayName.trim()
      ? existing.displayName.trim()
      : fallbackName;

  // Never overwrite custom displayName chosen by user on future Google logins
  if (existing.email !== email || existing.photoURL !== photoURL) {
    await updateDoc(userRef, { email, photoURL });
  }
  return { displayName: resolvedName, isNewProfile: false };
}

onAuthStateChanged(auth, async (user) => {
  if (user) {
    let customName = user.displayName || user.email?.split("@")[0] || "Player";
    let isNewProfile = false;
    try {
      await refreshToken(user);
      const tokenResult = await user.getIdTokenResult();
      window.__isVip = tokenResult?.claims?.vip === true;
      const synced = await syncUserProfile(user);
      customName = synced.displayName;
      isNewProfile = synced.isNewProfile;
    } catch (err) {
      console.error("[Firebase] Profile sync error:", err);
      window.__isVip = false;
    }

    window.__currentUser = {
      uid: user.uid,
      displayName: customName,
      email: user.email,
      photoURL: user.photoURL || null,
      isVip: !!window.__isVip,
      isNewProfile,
    };

    window.dispatchEvent(new CustomEvent("authReady", { detail: window.__currentUser }));
  } else {
    window.__currentUser = null;
    window.__firebaseToken = null;
    window.__isVip = false;
    if (refreshTimerId) clearTimeout(refreshTimerId);

    const protectedPaths = ["/lobby", "/review"];
    if (protectedPaths.some((p) => window.location.pathname.startsWith(p))) {
      window.location.href = "/";
    } else {
      window.dispatchEvent(new CustomEvent("authSignedOut"));
    }
  }
});

window.updateDisplayName = async (rawName) => {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in required.");
  const cleaned = typeof rawName === "string" ? rawName.trim().slice(0, 40) : "";
  if (!cleaned) throw new Error("Name cannot be empty.");

  await updateDoc(doc(db, "users", user.uid), { displayName: cleaned });
  localStorage.setItem(`chess_name_confirmed_${user.uid}`, "1");
  if (window.__currentUser) {
    window.__currentUser.displayName = cleaned;
  }
  window.dispatchEvent(new CustomEvent("nameUpdated", { detail: { displayName: cleaned } }));
  return cleaned;
};

window.verifyVipPhrase = async (phrase) => {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in required.");
  const token = window.__firebaseToken || (await refreshToken(user));
  const res = await fetch("/api/vip/verify", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ phrase }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || "Verification failed.");
  }
  await refreshToken(user);
  window.__isVip = true;
  if (window.__currentUser) window.__currentUser.isVip = true;
  window.dispatchEvent(new CustomEvent("vipUnlocked"));
  return true;
};

window.signInWithGoogle = async () => {
  const provider = new GoogleAuthProvider();
  provider.addScope("profile");
  provider.addScope("email");
  try {
    const result = await signInWithPopup(auth, provider);
    if (result.user) {
      await refreshToken(result.user);
      await syncUserProfile(result.user);
      window.location.href = "/lobby";
    }
  } catch (err) {
    console.error("[Auth] Google sign-in error:", err);
    if (err.code === "auth/popup-blocked") {
      try {
        await signInWithRedirect(auth, provider);
        return;
      } catch (redirectErr) {
        window.dispatchEvent(new CustomEvent("authError", { detail: `Login failed: ${redirectErr.message}` }));
        return;
      }
    }
    if (err.code !== "auth/popup-closed-by-user" && err.code !== "auth/cancelled-popup-request") {
      window.dispatchEvent(new CustomEvent("authError", { detail: `Login failed: ${err.message}` }));
    }
  }
};

window.signOutUser = async () => {
  await signOut(auth);
  window.location.href = "/";
};

window.getUserStats = async (uid) => {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? snap.data() : null;
};

window.getRecentGames = async (uid, limitCount = 10) => {
  try {
    const q = query(
      collection(db, "games"),
      where("playerUids", "array-contains", uid),
      orderBy("endedAt", "desc"),
      limit(limitCount)
    );
    const snaps = await getDocs(q);
    return snaps.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    // Fallback if composite index hasn't been created yet
    const fallbackQ = query(
      collection(db, "games"),
      where("playerUids", "array-contains", uid),
      limit(limitCount)
    );
    const snaps = await getDocs(fallbackQ);
    return snaps.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.endedAt?.seconds ?? 0) - (a.endedAt?.seconds ?? 0));
  }
};
