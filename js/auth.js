/* ═══════════════════════════════════════════════════════════
   MCU TRACKER — AUTHENTICATION + GUEST MODE
   Email/Password + Google Sign-In + Guest Fallback
   ═══════════════════════════════════════════════════════════ */

import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  updateProfile,
  setPersistence,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const auth = window.__mcuAuth;
const db = window.__mcuDb;

const ADMIN_EMAIL = "mcutrackersupport@gmail.com";

if (!auth || !db) {
  console.error("❌ auth.js: Firebase not initialized");
} else {
  const $ = id => document.getElementById(id);

  const authModal = $("authOverlay");
  const authForm = $("authForm");
  const authName = $("authName");
  const authEmail = $("authEmail");
  const authPassword = $("authPassword");
  const authNameField = $("authNameField");
  const authMessage = $("authMessage");
  const authSubmitBtn = $("authSubmit");
  const authTitle = $("authTitle");
  const authSubtitle = $("authSubtitle");
  const googleBtn = $("googleBtn");
  const authUserBox = $("authUserBox");
  const authUserName = $("authUserName");
  const authAvatar = $("authAvatar");
  const authOpenBtn = $("authOpenBtn");

  // Dashboard profile card
  const GUEST_NAME_KEY = "mcuGuestName";
  const v3Greeting = $("v3Greeting");
  const v3Avatar = $("v3Avatar");
  const v3NameInput = $("v3NameInput");
  const v3SaveName = $("v3SaveName");

  let currentUser = null;
  let suppressAuthListener = false;

  const safePhotoUrl = (url) => {
    if (typeof window.safeUrl === "function") return window.safeUrl(url);
    try {
      const parsed = new URL(String(url || "").trim());
      return (parsed.protocol === "https:" || parsed.protocol === "http:") ? parsed.href : "";
    } catch (e) {
      return "";
    }
  };

  function openAuthModal() {
    if (!authModal) return;
    authModal.classList.add("open");
    authModal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    setAuthMode("login");
    setTimeout(() => authEmail && authEmail.focus(), 250);
  }

  function closeAuthModal() {
    if (!authModal) return;
    authModal.classList.remove("open");
    authModal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    showMessage("");
  }

  function setAuthMode(mode) {
    document.querySelectorAll(".auth-tab").forEach(tab => {
      tab.classList.toggle("active", tab.dataset.authTab === mode);
    });
    const isSignup = mode === "signup";
    if (authNameField) authNameField.style.display = isSignup ? "grid" : "none";
    if (authName) authName.required = isSignup;
    if (authPassword) authPassword.autocomplete = isSignup ? "new-password" : "current-password";
    if (authTitle) authTitle.textContent = isSignup ? "Create account" : "Welcome back";
    if (authSubtitle) authSubtitle.textContent = isSignup
      ? "Create a secure account for your MCU journey."
      : "Sign in to sync your MCU tracker across devices.";
    if (authSubmitBtn) authSubmitBtn.textContent = isSignup ? "Create account" : "Login";
    showMessage("");
  }

  function showMessage(msg, ok = false) {
    if (authMessage) {
      authMessage.textContent = msg || "";
      authMessage.classList.toggle("success", ok);
    }
    // The sign-in screen has no access to the (hidden) auth modal's message,
    // so show the same text there too.
    const loginMsg = $("loginMessage");
    if (loginMsg) {
      loginMsg.textContent = msg || "";
      loginMsg.style.display = msg ? "block" : "none";
      loginMsg.style.color = ok ? "#34d399" : "#f87171";
    }
  }

  /* ═══════════ DASHBOARD PROFILE CARD ═══════════ */
  function getGuestName() {
    try { return (localStorage.getItem(GUEST_NAME_KEY) || "").trim() || "Guest"; }
    catch (e) { return "Guest"; }
  }

  function getShownName() {
    if (currentUser) {
      return currentUser.displayName || (currentUser.email ? currentUser.email.split("@")[0] : "User");
    }
    return getGuestName();
  }

  function renderAvatar(el, photoURL, name) {
    if (!el) return;
    el.textContent = "";
    const safePhoto = safePhotoUrl(photoURL);
    if (safePhoto) {
      const img = document.createElement("img");
      img.src = safePhoto;
      img.alt = name;
      img.referrerPolicy = "no-referrer";
      img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:inherit";
      img.onerror = () => {
        el.textContent = (name.trim().charAt(0) || "G").toUpperCase();
      };
      el.appendChild(img);
    } else {
      el.textContent = (name.trim().charAt(0) || "G").toUpperCase();
    }
  }

  function refreshProfileCard() {
    const name = getShownName();
    if (v3Greeting) v3Greeting.textContent = "Welcome back, " + name + " ⚡";
    renderAvatar(v3Avatar, currentUser ? currentUser.photoURL : "", name);
  }

  async function handleSaveName() {
    const name = v3NameInput ? v3NameInput.value.trim().slice(0, 24) : "";
    if (!name) { window.showToast("Enter a display name first.", "error"); return; }

    if (v3SaveName) v3SaveName.disabled = true;
    try {
      const liveUser = auth.currentUser;
      if (liveUser) {
        await updateProfile(liveUser, { displayName: name });
        await saveUserProfile(liveUser);
        await updateAuthUI(liveUser);
      } else {
        try { localStorage.setItem(GUEST_NAME_KEY, name); } catch (e) {}
        // Guest label in the header (only while the guest box is showing)
        if (authUserBox && authUserBox.style.display === "flex") {
          if (authUserName) authUserName.textContent = name;
          if (authAvatar) authAvatar.textContent = name.charAt(0).toUpperCase();
        }
        refreshProfileCard();
      }
      if (v3NameInput) v3NameInput.value = "";
      window.showToast("✓ Name saved", "ok");
    } catch (e) {
      console.error("Save name failed:", e);
      window.showToast("Could not save name. Try again.", "error");
    } finally {
      if (v3SaveName) v3SaveName.disabled = false;
    }
  }

  async function saveUserProfile(user) {
    if (!user) return;
    try {
      const ref = doc(db, "users", user.uid);
      const snap = await getDoc(ref);
      const isAdminEmail = (user.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase();

      if (!snap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          email: user.email || "",
          displayName: user.displayName || (user.email || "").split("@")[0] || "User",
          photoURL: user.photoURL || "",
          role: isAdminEmail ? "admin" : "user",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } else {
        await setDoc(ref, {
          email: user.email || snap.data().email || "",
          displayName: user.displayName || snap.data().displayName || "",
          photoURL: user.photoURL || snap.data().photoURL || "",
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
    } catch (e) {
      console.warn("Could not save user profile:", e);
    }
  }

  async function getUserRole(user) {
    if (!user) return "user";
    try {
      const snap = await getDoc(doc(db, "users", user.uid));
      if (snap.exists() && snap.data().role === "admin") return "admin";
      if ((user.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase()) return "admin";
      return "user";
    } catch (e) {
      return (user.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase() ? "admin" : "user";
    }
  }

  async function updateAuthUI(user) {
    currentUser = user;
    window.__mcuUser = user;

    if (user) {
      const role = await getUserRole(user);
      window.__mcuUserRole = role;

      const name = user.displayName || (user.email ? user.email.split("@")[0] : "User");

      if (authUserBox) authUserBox.style.display = "flex";
      if (authOpenBtn) authOpenBtn.style.display = "none";
      if (authUserName) authUserName.textContent = name;
      renderAvatar(authAvatar, user.photoURL, name);

      const adminBtn = $("authAdminBtn");
      if (adminBtn) adminBtn.style.display = role === "admin" ? "inline-block" : "none";

      window.setSyncStatus("synced", "ok");
    } else {
      window.__mcuUserRole = null;

      if (authUserBox) authUserBox.style.display = "none";
      if (authOpenBtn) authOpenBtn.style.display = "inline-block";
      const adminBtn = $("authAdminBtn");
      if (adminBtn) adminBtn.style.display = "none";

      window.setSyncStatus("not signed in", "idle");
    }

    refreshProfileCard();
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    if (!authForm) return;

    const activeTab = document.querySelector(".auth-tab.active");
    const mode = activeTab ? activeTab.dataset.authTab : "login";
    const email = authEmail.value.trim();
    const password = authPassword.value;
    const name = authName && authName.value ? authName.value.trim() : "";

    if (!email || !password) return;

    authSubmitBtn.disabled = true;
    authSubmitBtn.textContent = "Please wait…";
    showMessage("");
    suppressAuthListener = true;

    try {
      if (mode === "signup") {
        const cred = await createUserWithEmailAndPassword(auth, email, password);

        if (name) {
          try { await updateProfile(cred.user, { displayName: name }); } catch (err) {}
        }

        await saveUserProfile(cred.user);
        await updateAuthUI(cred.user);

        closeAuthModal();
        window.showToast("✓ Account created successfully!", "ok");
        document.dispatchEvent(new CustomEvent("user-logged-in", { detail: { user: cred.user } }));
      } else {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        await saveUserProfile(cred.user);
        await updateAuthUI(cred.user);

        closeAuthModal();
        window.showToast("✓ Logged in successfully!", "ok");
        document.dispatchEvent(new CustomEvent("user-logged-in", { detail: { user: cred.user } }));
      }
    } catch (err) {
      console.error("Auth error:", err);
      const messages = {
        "auth/invalid-credential": "Email or password is incorrect.",
        "auth/email-already-in-use": "That email is already registered.",
        "auth/weak-password": "Password must be at least 6 characters.",
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/network-request-failed": "Network error. Check your connection.",
        "auth/operation-not-allowed": "Email/Password sign-in is not enabled in Firebase.",
        "auth/unauthorized-domain": "This domain is not authorized in Firebase Authentication.",
        "auth/user-disabled": "This account has been disabled.",
        "permission-denied": "Firestore permission denied. Check rules."
      };
      showMessage(messages[err.code] || err.message || "Authentication failed.");
    } finally {
      suppressAuthListener = false;
      authSubmitBtn.disabled = false;
      authSubmitBtn.textContent = mode === "signup" ? "Create account" : "Login";
    }
  }

  /* ═══════════ GOOGLE LOGIN ═══════════ */
  async function handleGoogleLogin() {
    if (!googleBtn) return;

    const originalHTML = googleBtn.innerHTML;
    googleBtn.disabled = true;
    googleBtn.innerHTML = "Signing in…";
    suppressAuthListener = true;
    showMessage("");

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    try {
      const result = await signInWithPopup(auth, provider);
      if (result.user) {
        await saveUserProfile(result.user);
        await updateAuthUI(result.user);
        closeAuthModal();
        window.showToast("✓ Logged in with Google!", "ok");
        document.dispatchEvent(new CustomEvent("user-logged-in", { detail: { user: result.user } }));
      }
    } catch (err) {
      console.error("Google login error:", err);
      const messages = {
        "auth/popup-blocked": "Popup blocked. Please allow popups for this site and try again.",
        "auth/popup-closed-by-user": "Sign-in cancelled. Please try again.",
        "auth/cancelled-popup-request": "Another sign-in is in progress. Wait a moment.",
        "auth/unauthorized-domain": "This domain is not authorized in Firebase.",
        "auth/network-request-failed": "Network error. Check your connection.",
        "auth/account-exists-with-different-credential": "This email uses another sign-in method.",
        "auth/operation-not-allowed": "Google sign-in is not enabled in Firebase."
      };
      showMessage(messages[err.code] || err.message || "Google sign-in failed.");
    } finally {
      suppressAuthListener = false;
      googleBtn.disabled = false;
      googleBtn.innerHTML = originalHTML;
    }
  }

  async function handleLogout() {
    try {
      const hadUser = !!auth.currentUser;
      if (hadUser && typeof window.flushTrackerSave === "function") {
        await window.flushTrackerSave();
      }
      try { localStorage.removeItem("mcuVisited"); } catch (e) {}
      await signOut(auth);
      window.showToast("✓ Logged out", "ok");
      // Firebase fires onAuthStateChanged(null) automatically when a signed-in user logs out.
      // Only dispatch manually for Guest mode where auth.currentUser was already null.
      if (!hadUser) {
        document.dispatchEvent(new CustomEvent("user-logged-out"));
      }
    } catch (err) {
      console.error("Logout error:", err);
      window.showToast("Logout failed", "error");
    }
  }

  /* ═══════════ GUEST MODE LOGIC ═══════════ */
  function enterGuestUI(silent = false) {
    const guestName = getGuestName();
    try { localStorage.setItem("mcuVisited", "true"); } catch (e) {}

    if (authUserBox) authUserBox.style.display = "flex";
    if (authOpenBtn) authOpenBtn.style.display = "none";
    if (authUserName) authUserName.textContent = guestName;
    if (authAvatar) authAvatar.textContent = guestName.charAt(0).toUpperCase();

    const adminBtn = $("authAdminBtn");
    if (adminBtn) adminBtn.style.display = "none";

    const loginScreen = $("loginScreen");
    if (loginScreen) loginScreen.style.display = "none";

    showMessage("");
    window.__mcuUserRole = "guest";
    window.__mcuUser = null;
    window.setSyncStatus("Guest mode", "idle");
    refreshProfileCard();

    document.dispatchEvent(new CustomEvent("guest-entered"));
    if (!silent) {
      document.dispatchEvent(new CustomEvent("tracker-updated"));
      window.showToast("✓ Entered as Guest. Progress saves locally.", "ok");
    }
  }

  function handleGuestLogin() {
    enterGuestUI(false);
  }

  /* ═══════════ EVENT BINDINGS ═══════════ */
  if (authOpenBtn) authOpenBtn.addEventListener("click", openAuthModal);
  const authCloseBtn = $("authCloseBtn");
  if (authCloseBtn) authCloseBtn.addEventListener("click", closeAuthModal);
  const authLogoutBtn = $("authLogoutBtn");
  if (authLogoutBtn) authLogoutBtn.addEventListener("click", handleLogout);

  if (authModal) {
    authModal.addEventListener("click", e => {
      if (e.target === authModal) closeAuthModal();
    });
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && authModal && authModal.classList.contains("open")) {
      closeAuthModal();
    }
  });

  document.querySelectorAll(".auth-tab").forEach(tab => {
    tab.addEventListener("click", () => setAuthMode(tab.dataset.authTab));
  });

  if (authForm) authForm.addEventListener("submit", handleAuthSubmit);
  if (googleBtn) googleBtn.addEventListener("click", handleGoogleLogin);

  if (v3SaveName) v3SaveName.addEventListener("click", handleSaveName);
  if (v3NameInput) {
    v3NameInput.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); handleSaveName(); }
    });
  }
  refreshProfileCard();

  const adminBtn = $("authAdminBtn");
  if (adminBtn) {
    adminBtn.addEventListener("click", () => {
      document.dispatchEvent(new CustomEvent("admin-open"));
    });
  }

  /* ═══════════ PERSISTENCE ═══════════ */
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch (e) {
    console.warn("Persistence setup failed:", e);
  }

  /* ═══════════ AUTH STATE LISTENER ═══════════ */
  onAuthStateChanged(auth, async user => {
    if (suppressAuthListener) return;
    await updateAuthUI(user);
    if (user) {
      document.dispatchEvent(new CustomEvent("user-logged-in", { detail: { user } }));
    } else {
      let returningGuest = false;
      try { returningGuest = localStorage.getItem("mcuVisited") === "true"; } catch (e) {}
      if (returningGuest) {
        enterGuestUI(true);
      } else {
        document.dispatchEvent(new CustomEvent("user-logged-out"));
      }
    }
  });

  window.openAuthModal = openAuthModal;
  window.closeAuthModal = closeAuthModal;
  window.handleLogout = handleLogout;
  window.handleGuestLogin = handleGuestLogin;
  window.getUserRole = getUserRole;

  console.log("✅ Auth module loaded (Guest Mode Supported)");
}