/* ═══════════════════════════════════════════════════════════
   MCU TRACKER — MASTER ADMIN PANEL
   Timer Edit & Save Fixed
   ═══════════════════════════════════════════════════════════ */

import {
  collection,
  getDocs,
  getDoc,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const auth = window.__mcuAuth;
const db = window.__mcuDb;

const ADMIN_EMAIL = "mcutrackersupport@gmail.com";
const RENDER_BACKEND_URL = "https://marvel-mcu-tracker.onrender.com"; 

if (!auth || !db) {
  console.error("❌ admin.js: Firebase not initialized");
} else {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

  const safeImgUrl = u => {
    if (typeof window.safeUrl === "function") return window.safeUrl(u);
    try {
      const v = String(u || "").trim();
      if (!v) return "";
      const url = new URL(v);
      return (url.protocol === "https:" || url.protocol === "http:") ? url.href : "";
    } catch (e) { return ""; }
  };

  const makeSlug = (text, prefix) => {
    const slug = String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return slug || `${prefix}-${Date.now()}`;
  };

  const parseSlot = val => {
    if (val === null || val === undefined || val === "") return 999;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 999;
  };

  let catalogCache = [];
  let usersCache = [];
  let editingMovieId = null; // original Firestore doc id while editing a catalog item
  let editingTimerId = null; // original Firestore doc id while editing a timer
  let adminDefaultTheme = "cap";
  let adminCustomCategories = [];
  let timerTmdbFetchSeq = 0;

  async function isAdmin(user) {
    if (!user) return false;
    if ((user.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase()) return true;
    try {
      const snap = await getDoc(doc(db, "users", user.uid));
      return snap.exists() && snap.data().role === "admin";
    } catch (e) {
      return false;
    }
  }

  async function requireAdmin() {
    const u = auth.currentUser;
    if (!u) throw new Error("Please login first.");
    if (!(await isAdmin(u))) throw new Error("Admin access required.");
    return u;
  }

  // Login token proving to the backend that this is the admin
  async function authHeaders() {
    const u = auth.currentUser;
    if (!u) throw new Error("Please login first.");
    const token = await u.getIdToken();
    return { Authorization: "Bearer " + token };
  }

  // Only normal web links may be saved
  function cleanUrl(u) {
    const v = String(u || "").trim();
    if (!v) return "";
    try {
      const url = new URL(v);
      if (url.protocol === "https:" || url.protocol === "http:") return url.href;
    } catch (e) {}
    throw new Error("Links must start with https:// — check: " + v.slice(0, 40));
  }

  function adminToast(msg, isError) {
    if (window.showToast) window.showToast(msg, isError ? "error" : "ok");
  }

  /* ═══════════ OPEN / CLOSE ═══════════ */
  async function openAdminPanel() {
    const user = auth.currentUser;
    if (!user) {
      if (window.showToast) window.showToast("Please login first.", "error");
      return;
    }
    if (!(await isAdmin(user))) {
      if (window.showToast) window.showToast("Admin access required.", "error");
      return;
    }

    const panel = $("adminPanel");
    if (!panel) return;

    panel.classList.add("open");
    panel.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    const who = $("adminWhoami");
    if (who) who.textContent = "Signed in as: " + user.email;

    switchAdminTab("dashboard");
  }

  function closeAdminPanel() {
    const panel = $("adminPanel");
    if (!panel) return;
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  /* ═══════════ TABS ═══════════ */
  function switchAdminTab(tab) {
    document.querySelectorAll(".admin-tab").forEach(t => {
      t.classList.toggle("active", t.dataset.adminTab === tab);
    });
    document.querySelectorAll(".admin-pane").forEach(p => {
      p.classList.toggle("active", p.dataset.adminPane === tab);
    });

    if (tab !== "add") {
      const mStatus = $("movieFormStatus");
      if (mStatus) mStatus.textContent = "";
    }
    if (tab !== "timers") {
      const tStatus = $("timerStatus");
      if (tStatus) tStatus.textContent = "";
    }

    if (tab === "dashboard") loadDashboard();
    if (tab === "catalog") loadCatalog();
    if (tab === "timers") loadTimers();
    if (tab === "users") loadUsers();
    if (tab === "feedback") loadFeedback();
  }

  /* ═══════════ DASHBOARD ═══════════ */
  async function loadDashboard() {
    try {
      await requireAdmin();

      const [usersSnap, moviesSnap] = await Promise.all([
        getDocs(collection(db, "users")),
        getDocs(collection(db, "movies"))
      ]);

      const movies = moviesSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      const movieIds = new Set(movies.map(m => m.id));

      const set = (id, val) => { const el = $(id); if (el) el.textContent = val; };
      set("adminStatUsers", usersSnap.size);
      set("adminStatMovies", moviesSnap.size);

      let totalWatched = 0, totalFavs = 0;
      const watchCount = {};

      // Fetch trackers in parallel instead of sequentially (avoids N+1 latency)
      const trackerResults = await Promise.allSettled(
        usersSnap.docs.slice(0, 100).map(u => getDoc(doc(db, "users", u.id, "private", "tracker")))
      );
      trackerResults.forEach(res => {
        if (res.status !== "fulfilled" || !res.value.exists()) return;
        const data = res.value.data();
        const w = data.watched || {};
        Object.entries(w).forEach(([k, v]) => {
          if (v && movieIds.has(k)) {
            watchCount[k] = (watchCount[k] || 0) + 1;
            totalWatched++;
          }
        });
        Object.entries(data.favorites || {}).forEach(([k, v]) => {
          if (v && movieIds.has(k)) totalFavs++;
        });
      });

      set("adminStatWatched", totalWatched);
      set("adminStatFavs", totalFavs);

      const top = Object.entries(watchCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
      const max = top[0] ? top[0][1] : 1;

      const topEl = $("adminTopMovies");
      if (topEl) {
        topEl.innerHTML = top.map(([mid, cnt]) => {
          const m = movies.find(x => x.id === mid);
          const pct = Math.round((cnt / max) * 100);
          return `<div style="margin-bottom:12px">
            <div style="display:flex;justify-content:space-between;margin-bottom:4px;font-size:0.75rem">
              <span>${esc(m && m.title ? m.title : mid)}</span>
              <b style="color:var(--primary)">${cnt}</b>
            </div>
            <div style="height:6px;background:var(--card-2);border-radius:3px;overflow:hidden">
              <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,var(--primary),var(--secondary));border-radius:3px;transition:width 0.5s ease"></div>
            </div>
          </div>`;
        }).join("") || "<p style='opacity:0.6;font-size:0.8rem'>No data yet.</p>";
      }
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  /* ═══════════ TMDB SEARCH VIA RENDER ═══════════ */
  let tmdbFetchSeq = 0;

  async function tmdbSearch() {
    const type = ($("tmdbType") && $("tmdbType").value) || "movie";
    const queryText = $("tmdbQuery") ? $("tmdbQuery").value.trim() : "";
    if (!queryText) { adminToast("Type a title to search.", true); return; }

    const resultsEl = $("tmdbResults");
    const seq = ++tmdbFetchSeq;
    if (resultsEl) resultsEl.innerHTML = "<p style='padding:12px;opacity:0.7'>Searching TMDB…</p>";

    const wakeHint = setTimeout(() => {
      if (seq === tmdbFetchSeq && resultsEl) {
        resultsEl.innerHTML = "<p style='padding:12px;opacity:0.75'>Still searching… (Render free backend can take ~50s to wake up)</p>";
      }
    }, 3500);

    try {
      const res = await fetch(`${RENDER_BACKEND_URL}/api/tmdb/search?type=${encodeURIComponent(type)}&query=${encodeURIComponent(queryText)}`, {
        headers: await authHeaders(),
        signal: AbortSignal.timeout(65000)
      });
      if (seq !== tmdbFetchSeq) return;
      if (!res.ok) {
        let serverMsg = "";
        try { const errJson = await res.json(); serverMsg = errJson && errJson.error ? errJson.error : ""; } catch (e) {}
        throw new Error(serverMsg || (res.status === 401 || res.status === 403 ? "Admin login required for TMDB search." : "Server error: " + res.status));
      }
      const data = await res.json();
      if (seq !== tmdbFetchSeq) return;

      const results = (data.results || []).slice(0, 20);

      if (!results.length) {
        if (resultsEl) resultsEl.innerHTML = "<p style='padding:12px;opacity:0.7'>No results.</p>";
        return;
      }

      if (resultsEl) {
        resultsEl.innerHTML = results.map(r => {
          const poster = r.poster_path
            ? "https://image.tmdb.org/t/p/w300" + r.poster_path
            : "https://placehold.co/300x450/0d1422/00e5ff?text=No+Poster";
          const year = esc((r.release_date || r.first_air_date || "").slice(0, 4));
          return `<div class="tmdb-result" data-tmdb-id="${esc(r.id)}">
            <img src="${esc(poster)}" alt="${esc(r.title || r.name || "")}">
            <div class="tmdb-result-info">
              <b>${esc(r.title || r.name || "")}</b>
              <small>${year} • ⭐ ${(Number(r.vote_average) || 0).toFixed(1)}</small>
            </div>
          </div>`;
        }).join("");

        resultsEl.querySelectorAll(".tmdb-result").forEach(card => {
          card.addEventListener("click", () => fillFromTmdb(card.dataset.tmdbId, type, card));
        });
      }
    } catch (e) {
      if (seq !== tmdbFetchSeq) return;
      console.error(e);
      adminToast(e.message, true);
      if (resultsEl) resultsEl.innerHTML = "<p style='color:var(--danger);padding:12px'>" + esc(e.message) + "</p>";
    } finally {
      clearTimeout(wakeHint);
    }
  }

  async function fillFromTmdb(id, type, cardEl) {
    const seq = ++tmdbFetchSeq;
    const resultsEl = $("tmdbResults");
    if (resultsEl) resultsEl.querySelectorAll(".tmdb-result").forEach(c => { c.style.opacity = c === cardEl ? "1" : "0.55"; });
    adminToast("⏳ Loading details from TMDB…");

    try {
      const res = await fetch(`${RENDER_BACKEND_URL}/api/tmdb/details/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, {
        headers: await authHeaders(),
        signal: AbortSignal.timeout(65000)
      });
      if (seq !== tmdbFetchSeq) return;
      if (!res.ok) {
        let serverMsg = "";
        try { const errJson = await res.json(); serverMsg = errJson && errJson.error ? errJson.error : ""; } catch (e) {}
        throw new Error(serverMsg || (res.status === 401 || res.status === 403 ? "Admin login required for TMDB." : "Server error: " + res.status));
      }
      const d = await res.json();
      if (seq !== tmdbFetchSeq) return;

      const title = d.title || d.name || "";
      const slug = makeSlug(title, type === "tv" ? "series" : "movie");
      const year = (d.release_date || d.first_air_date || "").slice(0, 4);
      const videos = (d.videos && d.videos.results) || [];
      const trailer =
        videos.find(v => v.type === "Trailer" && v.site === "YouTube") ||
        videos.find(v => v.type === "Teaser" && v.site === "YouTube");
      const runtime = type === "tv"
        ? (Array.isArray(d.episode_run_time) && d.episode_run_time[0] ? d.episode_run_time[0] : "")
        : (d.runtime || "");
      const cast = ((d.credits && d.credits.cast) || []).slice(0, 10).map(c => c.name).join(", ");
      const genres = (d.genres || []).map(g => g.name).join(", ");

      const set = (eid, val) => { const el = $(eid); if (el) el.value = val == null ? "" : val; };
      editingMovieId = null;
      set("mId", slug);
      set("mTitle", title);
      set("mType", type === "tv" ? "series" : "movie");
      set("mYear", year);
      set("mReleaseDate", d.release_date || d.first_air_date || "");
      set("mRating", (Number(d.vote_average) || 0).toFixed(1));
      set("mRuntime", runtime);
      set("mPoster", d.poster_path ? "https://image.tmdb.org/t/p/w500" + d.poster_path : "");
      set("mBackdrop", d.backdrop_path ? "https://image.tmdb.org/t/p/w780" + d.backdrop_path : "");
      set("mTrailer", trailer ? "https://www.youtube.com/watch?v=" + trailer.key : "");
      set("mDescription", d.overview || "");
      set("mCast", cast);
      set("mGenres", genres);

      adminToast("✓ Auto-filled from TMDB. Review and save.");
    } catch (e) {
      if (seq !== tmdbFetchSeq) return;
      console.error(e);
      adminToast(e.message, true);
    } finally {
      if (resultsEl) resultsEl.querySelectorAll(".tmdb-result").forEach(c => { c.style.opacity = ""; });
    }
  }

  /* ═══════════ SAVE MOVIE ═══════════ */
  function buildMoviePayload(status) {
    const user = auth.currentUser;
    const val = id => { const el = $(id); return el ? el.value.trim() : ""; };
    const title = val("mTitle");
    const rawId = val("mId");
    const id = rawId ? makeSlug(rawId, "movie") : (title ? makeSlug(title, "movie") : "");

    const rawRating = parseFloat(val("mRating"));
    const rating = Number.isFinite(rawRating) ? Math.min(10, Math.max(0, rawRating)) : 0;

    const rawYear = val("mYear");
    let year = null;
    if (rawYear !== "") {
      const parsedYear = parseInt(rawYear, 10);
      if (!Number.isFinite(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
        throw new Error("Year must be between 1900 and 2100.");
      }
      year = parsedYear;
    }

    const rawRuntime = val("mRuntime");
    let runtime = null;
    if (rawRuntime !== "") {
      const parsedRuntime = parseInt(rawRuntime, 10);
      if (!Number.isFinite(parsedRuntime) || parsedRuntime < 1 || parsedRuntime > 2000) {
        throw new Error("Runtime must be between 1 and 2000 minutes.");
      }
      runtime = parsedRuntime;
    }

    return {
      id,
      title,
      type: val("mType") || "movie",
      category: val("mCategory"),
      year,
      releaseDate: val("mReleaseDate"),
      rating,
      runtime,
      phase: val("mPhase") || "MCU",
      importance: val("mImportance") || "Important",
      timelineSlot: parseSlot(val("mSlot")),
      poster: cleanUrl(val("mPoster")),
      backdrop: cleanUrl(val("mBackdrop")),
      trailer: cleanUrl(val("mTrailer")),
      downloadUrl: cleanUrl(val("mDownload")),
      watchUrl: cleanUrl(val("mWatchUrl")),
      description: val("mDescription"),
      cast: val("mCast"),
      genres: val("mGenres"),
      status: status,
      updatedAt: serverTimestamp(),
      updatedBy: user ? user.uid : "?"
    };
  }

  async function saveMovie(status) {
    try {
      await requireAdmin();
      const payload = buildMoviePayload(status);
      if (!payload.id || !payload.title) throw new Error("ID and Title are required.");

      // Don't silently overwrite a different movie that has the same ID
      const existing = await getDoc(doc(db, "movies", payload.id));
      if (existing.exists() && editingMovieId !== payload.id) {
        throw new Error('A movie with ID "' + payload.id + '" already exists. Edit it from the Catalog, or change the ID.');
      }

      if (editingMovieId && editingMovieId !== payload.id) {
        const ok = confirm(
          `Renaming ID from "${editingMovieId}" to "${payload.id}" will orphan existing users' watched/favorite/dropped progress for "${editingMovieId}". Continue?`
        );
        if (!ok) return;
      }

      await setDoc(doc(db, "movies", payload.id), payload, { merge: true });

      // If the admin renamed the ID of an existing movie, remove the old doc to prevent orphans
      if (editingMovieId && editingMovieId !== payload.id) {
        await deleteDoc(doc(db, "movies", editingMovieId));
      }

      const statusEl = $("movieFormStatus");
      if (statusEl) {
        statusEl.textContent = status === "draft" ? "✓ Draft saved." : "✓ Published!";
        statusEl.style.color = "var(--success)";
      }
      adminToast(status === "draft" ? "📝 Draft saved" : "✅ Published!");
      editingMovieId = payload.id;
      document.dispatchEvent(new CustomEvent("movies-changed"));
    } catch (e) {
      console.error(e);
      const statusEl = $("movieFormStatus");
      if (statusEl) { statusEl.textContent = e.message; statusEl.style.color = "var(--danger)"; }
      adminToast(e.message, true);
    }
  }

  function clearMovieForm() {
    ["mId","mTitle","mCategory","mYear","mReleaseDate","mRating","mRuntime","mPhase","mSlot",
     "mPoster","mBackdrop","mTrailer","mDownload","mWatchUrl",
     "mDescription","mCast","mGenres","tmdbQuery"].forEach(id => {
      const el = $(id); if (el) el.value = "";
    });
    const resultsEl = $("tmdbResults"); if (resultsEl) resultsEl.innerHTML = "";
    const typeEl = $("mType"); if (typeEl) typeEl.value = "movie";
    const impEl = $("mImportance"); if (impEl) impEl.value = "Important";
    const statusEl = $("movieFormStatus"); if (statusEl) statusEl.textContent = "";
    editingMovieId = null;
  }

  /* ═══════════ CATALOG ═══════════ */
  function renderCatalog() {
    const searchEl = $("catalogSearch");
    const filterEl = $("catalogFilter");
    const search = searchEl ? searchEl.value.toLowerCase().trim() : "";
    const filter = filterEl ? filterEl.value : "all";

    const filtered = catalogCache.filter(x => {
      if (search && !((x.id + " " + (x.title || "")).toLowerCase().includes(search))) return false;
      if (filter === "published" && x.status === "draft") return false;
      if (filter === "draft" && x.status !== "draft") return false;
      return true;
    });

    const listEl = $("catalogList");
    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML = "<p style='padding:20px;text-align:center;opacity:0.6'>No movies found.</p>";
      return;
    }

    listEl.innerHTML = filtered.map(x => {
      const badge = x.status === "draft"
        ? '<span class="badge badge-draft">DRAFT</span>'
        : '<span class="badge badge-published">LIVE</span>';
      const thumbSrc = safeImgUrl(x.poster);
      const slot = parseSlot(x.timelineSlot);
      return `<div class="admin-row">
        <div class="admin-row-content">
          ${thumbSrc ? `<img class="admin-row-thumb" src="${esc(thumbSrc)}" onerror="this.style.display='none'" alt="">` : ""}
          <div class="admin-row-text">
            <b>${esc(x.title || x.id)}</b>
            <small>${esc(x.type || "movie")}${x.category ? " • " + esc(x.category) : ""} • Slot ${slot < 999 ? slot : "?"} • ${badge}</small>
          </div>
        </div>
        <div class="admin-row-actions">
          <button type="button" data-catalog-edit="${esc(x.id)}">✏️ Edit</button>
          <button type="button" class="danger" data-catalog-delete="${esc(x.id)}">🗑️</button>
        </div>
      </div>`;
    }).join("");

    listEl.querySelectorAll("[data-catalog-edit]").forEach(btn => {
      btn.onclick = () => editMovie(btn.dataset.catalogEdit);
    });
    listEl.querySelectorAll("[data-catalog-delete]").forEach(btn => {
      btn.onclick = () => deleteMovie(btn.dataset.catalogDelete);
    });
  }

  async function loadCatalog() {
    try {
      await requireAdmin();
      const snap = await getDocs(collection(db, "movies"));
      const items = [];
      snap.forEach(d => items.push({ id: d.id, ...d.data() }));
      items.sort((a, b) => parseSlot(a.timelineSlot) - parseSlot(b.timelineSlot) || (a.title || "").localeCompare(b.title || ""));
      catalogCache = items;
      renderCatalog();
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  async function editMovie(id) {
    try {
      await requireAdmin();
      const snap = await getDoc(doc(db, "movies", id));
      if (!snap.exists()) {
        adminToast("This movie no longer exists.", true);
        loadCatalog();
        return;
      }
      const x = { id: snap.id, ...snap.data() };
      const set = (elId, val) => { const el = $(elId); if (el) el.value = val == null ? "" : val; };

      set("mId", x.id);
      set("mTitle", x.title);
      set("mType", x.type || "movie");
      set("mCategory", x.category || "");
      set("mYear", x.year);
      set("mReleaseDate", x.releaseDate);
      set("mRating", x.rating);
      set("mRuntime", x.runtime);
      set("mPhase", x.phase);
      set("mImportance", x.importance || "Important");
      set("mSlot", x.timelineSlot === 999 ? "" : x.timelineSlot);
      set("mPoster", x.poster);
      set("mBackdrop", x.backdrop);
      set("mTrailer", x.trailer);
      set("mDownload", x.downloadUrl);
      set("mWatchUrl", x.watchUrl);
      set("mDescription", x.description);
      set("mCast", Array.isArray(x.cast) ? x.cast.join(", ") : x.cast);
      set("mGenres", Array.isArray(x.genres) ? x.genres.join(", ") : x.genres);

      editingMovieId = x.id;
      switchAdminTab("add");
      adminToast("✓ Loaded for editing");
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  async function deleteMovie(id) {
    try {
      await requireAdmin();
      if (!confirm('Delete "' + id + '"?')) return;
      await deleteDoc(doc(db, "movies", id));
      adminToast("🗑️ Deleted");
      loadCatalog();
      document.dispatchEvent(new CustomEvent("movies-changed"));
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  /* ═══════════ TIMERS (FULL EDIT, CHANGE, DELETE & DEFAULT TOGGLE) ═══════════ */
  const TIMER_CONFIG_ID = "default-settings";
  let defaultCountdownHidden = false;

  function updateTimerDatePreview() {
    const dateEl = $("timerDate");
    const previewEl = $("timerDatePreview");
    if (!previewEl) return;
    const raw = dateEl ? dateEl.value : "";
    if (!raw) {
      previewEl.textContent = "Displayed on homepage in India Time (IST).";
      return;
    }
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) {
      previewEl.textContent = "Invalid date selected.";
      return;
    }
    const ist = d.toLocaleString("en-IN", {
      day: "numeric", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata"
    });
    previewEl.textContent = `Homepage display (IST): ${ist}`;
  }

  function updateTimerFormMode(timerTitle) {
    const saveBtn = $("timerSave");
    const clearBtn = $("timerClear");
    const noticeEl = $("timerEditingNotice");
    if (editingTimerId) {
      if (saveBtn) saveBtn.textContent = "💾 Update Timer";
      if (clearBtn) clearBtn.textContent = "✕ Cancel Edit";
      if (noticeEl) {
        noticeEl.style.display = "block";
        noticeEl.textContent = `Editing existing timer: ${timerTitle || editingTimerId} (saving will update this timer)`;
      }
    } else {
      if (saveBtn) saveBtn.textContent = "💾 Save Timer";
      if (clearBtn) clearBtn.textContent = "🧹 Clear";
      if (noticeEl) {
        noticeEl.style.display = "none";
        noticeEl.textContent = "";
      }
    }
  }

  function clearTimerForm() {
    ["timerTitle", "timerDate", "timerPoster", "timerSubtitle", "timerTmdbQuery"].forEach(id => {
      const el = $(id); if (el) el.value = "";
    });
    const tRes = $("timerTmdbResults"); if (tRes) tRes.innerHTML = "";
    const statusEl = $("timerStatus"); if (statusEl) statusEl.textContent = "";
    editingTimerId = null;
    updateTimerFormMode("");
    updateTimerDatePreview();
  }

  function updateCategoryDatalist() {
    const dl = $("categoryOptions");
    if (!dl) return;
    const allCats = [...new Set(["PRE-MCU", ...adminCustomCategories])];
    dl.innerHTML = allCats.map(c => `<option value="${esc(c)}">`).join("");
  }

  function renderAdminConfigControls() {
    const themeSel = $("adminDefaultThemeSelect");
    if (themeSel && adminDefaultTheme) themeSel.value = adminDefaultTheme;

    const listEl = $("customCategoriesList");
    if (listEl) {
      if (!adminCustomCategories.length) {
        listEl.innerHTML = "<p style='opacity:0.65;font-size:0.8rem'>No custom categories yet (PRE-MCU is built-in). Add one like X-Men, Sony-Verse, or Defenders.</p>";
      } else {
        listEl.innerHTML = adminCustomCategories.map(cat => `
          <div class="admin-row" style="margin-bottom:6px">
            <div class="admin-row-content"><div class="admin-row-text"><b>🏷️ ${esc(cat)}</b></div></div>
            <div class="admin-row-actions">
              <button type="button" class="danger" data-cat-delete="${esc(cat)}">🗑️</button>
            </div>
          </div>`).join("");
        listEl.querySelectorAll("[data-cat-delete]").forEach(btn => {
          btn.onclick = () => deleteCustomCategory(btn.dataset.catDelete);
        });
      }
    }
    updateCategoryDatalist();
  }

  async function saveDefaultTheme() {
    const themeSel = $("adminDefaultThemeSelect");
    const key = themeSel ? themeSel.value : "cap";
    try {
      await requireAdmin();
      await setDoc(doc(db, "timers", TIMER_CONFIG_ID), {
        isConfig: true,
        defaultTheme: key,
        updatedAt: serverTimestamp()
      }, { merge: true });
      adminDefaultTheme = key;
      window.__mcuAdminDefaultTheme = key;
      document.dispatchEvent(new CustomEvent("timers-changed"));
      adminToast(`✓ Global default theme set to ${key}`);
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  async function addCustomCategory() {
    const inp = $("newCategoryInput");
    const raw = inp ? inp.value.trim() : "";
    if (!raw) { adminToast("Enter a category name.", true); return; }
    if (adminCustomCategories.some(c => c.toLowerCase() === raw.toLowerCase())) {
      adminToast("Category already exists.", true);
      return;
    }
    try {
      await requireAdmin();
      const nextCats = [...adminCustomCategories, raw];
      await setDoc(doc(db, "timers", TIMER_CONFIG_ID), {
        isConfig: true,
        customCategories: nextCats,
        updatedAt: serverTimestamp()
      }, { merge: true });
      adminCustomCategories = nextCats;
      window.__mcuCustomCategories = nextCats;
      if (inp) inp.value = "";
      renderAdminConfigControls();
      document.dispatchEvent(new CustomEvent("config-updated"));
      document.dispatchEvent(new CustomEvent("timers-changed"));
      adminToast(`✓ Category "${raw}" added`);
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  async function deleteCustomCategory(catName) {
    if (!confirm(`Delete custom category "${catName}"?`)) return;
    try {
      await requireAdmin();
      const nextCats = adminCustomCategories.filter(c => c !== catName);
      await setDoc(doc(db, "timers", TIMER_CONFIG_ID), {
        isConfig: true,
        customCategories: nextCats,
        updatedAt: serverTimestamp()
      }, { merge: true });
      adminCustomCategories = nextCats;
      window.__mcuCustomCategories = nextCats;
      renderAdminConfigControls();
      document.dispatchEvent(new CustomEvent("config-updated"));
      document.dispatchEvent(new CustomEvent("timers-changed"));
      adminToast(`🗑️ Category "${catName}" removed`);
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  async function timerTmdbSearch() {
    const type = ($("timerTmdbType") && $("timerTmdbType").value) || "movie";
    const queryText = $("timerTmdbQuery") ? $("timerTmdbQuery").value.trim() : "";
    if (!queryText) { adminToast("Type a title to search TMDB.", true); return; }

    const resultsEl = $("timerTmdbResults");
    const seq = ++timerTmdbFetchSeq;
    if (resultsEl) resultsEl.innerHTML = "<p style='padding:12px;opacity:0.7'>Searching TMDB…</p>";

    try {
      const res = await fetch(`${RENDER_BACKEND_URL}/api/tmdb/search?type=${encodeURIComponent(type)}&query=${encodeURIComponent(queryText)}`, {
        headers: await authHeaders(),
        signal: AbortSignal.timeout(65000)
      });
      if (seq !== timerTmdbFetchSeq) return;
      if (!res.ok) throw new Error("Server error: " + res.status);
      const data = await res.json();
      const results = (data.results || []).slice(0, 12);
      if (!results.length) {
        if (resultsEl) resultsEl.innerHTML = "<p style='padding:12px;opacity:0.7'>No results.</p>";
        return;
      }
      if (resultsEl) {
        resultsEl.innerHTML = results.map(r => {
          const poster = r.poster_path
            ? "https://image.tmdb.org/t/p/w300" + r.poster_path
            : "https://placehold.co/300x450/0d1422/00e5ff?text=No+Poster";
          const rDate = r.release_date || r.first_air_date || "";
          return `<div class="tmdb-result" data-timer-tmdb-id="${esc(r.id)}" data-timer-tmdb-date="${esc(rDate)}" data-timer-tmdb-poster="${esc(r.poster_path ? "https://image.tmdb.org/t/p/w500" + r.poster_path : "")}" data-timer-tmdb-title="${esc(r.title || r.name || "")}">
            <img src="${esc(poster)}" alt="${esc(r.title || r.name || "")}">
            <div class="tmdb-result-info">
              <b>${esc(r.title || r.name || "")}</b>
              <small>${esc(rDate || "TBA")} • ⭐ ${(Number(r.vote_average) || 0).toFixed(1)}</small>
            </div>
          </div>`;
        }).join("");

        resultsEl.querySelectorAll(".tmdb-result").forEach(card => {
          card.addEventListener("click", () => {
            const titleEl = $("timerTitle");
            const dateEl = $("timerDate");
            const posterEl = $("timerPoster");
            const subEl = $("timerSubtitle");
            if (titleEl) titleEl.value = card.dataset.timerTmdbTitle || "";
            if (posterEl) posterEl.value = card.dataset.timerTmdbPoster || "";
            if (dateEl && card.dataset.timerTmdbDate) {
              dateEl.value = card.dataset.timerTmdbDate + "T00:00";
            }
            if (subEl && !subEl.value.trim()) {
              subEl.value = type === "tv" ? "UPCOMING SERIES" : "UPCOMING MOVIE";
            }
            updateTimerDatePreview();
            adminToast("✓ Timer auto-filled from TMDB!");
          });
        });
      }
    } catch (e) {
      if (seq !== timerTmdbFetchSeq) return;
      console.error(e);
      adminToast(e.message, true);
      if (resultsEl) resultsEl.innerHTML = `<p style="color:var(--danger);padding:12px">${esc(e.message)}</p>`;
    }
  }

  function updateDefaultToggleUI() {
    const btn = $("toggleDefaultTimerBtn");
    const label = $("defaultTimerStatus");
    if (label) {
      label.textContent = defaultCountdownHidden
        ? "Fallback Doomsday countdown is currently HIDDEN when no custom timers are active."
        : "Fallback Doomsday countdown is currently SHOWN when no upcoming custom timers exist.";
    }
    if (btn) {
      btn.textContent = defaultCountdownHidden ? "👁️ Show Default Countdown" : "🚫 Hide Default Countdown";
    }
  }

  async function toggleDefaultCountdown() {
    try {
      await requireAdmin();
      const nextHidden = !defaultCountdownHidden;
      await setDoc(doc(db, "timers", TIMER_CONFIG_ID), {
        isConfig: true,
        hideDefault: nextHidden,
        updatedAt: serverTimestamp()
      }, { merge: true });
      defaultCountdownHidden = nextHidden;
      updateDefaultToggleUI();
      document.dispatchEvent(new CustomEvent("timers-changed"));
      adminToast(nextHidden ? "Default countdown hidden" : "Default countdown restored");
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  async function loadTimers() {
    const listEl = $("timerList");
    try {
      await requireAdmin();
      const snap = await getDocs(collection(db, "timers"));
      const timers = [];
      defaultCountdownHidden = false;
      adminDefaultTheme = "cap";
      adminCustomCategories = [];
      snap.forEach(d => {
        const data = d.data();
        if (d.id === TIMER_CONFIG_ID || data.isConfig) {
          defaultCountdownHidden = !!data.hideDefault;
          if (typeof data.defaultTheme === "string" && data.defaultTheme) {
            adminDefaultTheme = data.defaultTheme;
          }
          if (Array.isArray(data.customCategories)) {
            adminCustomCategories = [...new Set(
              data.customCategories.map(c => String(c || "").trim()).filter(Boolean)
            )];
          }
          return;
        }
        timers.push({ id: d.id, ...data });
      });

      updateDefaultToggleUI();
      renderAdminConfigControls();
      if (!listEl) return;

      const now = Date.now();
      timers.sort((a, b) => {
        const ma = a.targetDate ? new Date(a.targetDate).getTime() : Infinity;
        const mb = b.targetDate ? new Date(b.targetDate).getTime() : Infinity;
        return ma - mb;
      });

      const liveTimer = timers.find(t => {
        const ms = t.targetDate ? new Date(t.targetDate).getTime() : NaN;
        return Number.isFinite(ms) && ms > now;
      });

      if (!timers.length) {
        listEl.innerHTML = "<p style='padding:20px;text-align:center;opacity:0.6'>No custom timers created yet.</p>";
        return;
      }

      listEl.innerHTML = timers.map(t => {
        const ms = t.targetDate ? new Date(t.targetDate).getTime() : NaN;
        const isLive = liveTimer && liveTimer.id === t.id;
        const isExpired = Number.isFinite(ms) && ms <= now;
        const badge = isLive
          ? '<span class="badge badge-published">LIVE</span>'
          : isExpired
            ? '<span class="badge badge-draft">EXPIRED</span>'
            : '<span class="badge badge-user">UPCOMING</span>';
        const dateStr = Number.isFinite(ms)
          ? new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST"
          : "No date";
        const thumbSrc = safeImgUrl(t.poster);
        return `<div class="admin-row">
          <div class="admin-row-content">
            ${thumbSrc ? `<img class="admin-row-thumb" src="${esc(thumbSrc)}" onerror="this.style.display='none'" alt="">` : ""}
            <div class="admin-row-text">
              <b>${esc(t.title || t.id)}</b>
              <small>${esc(dateStr)} • ${badge}${t.subtitle ? " • " + esc(t.subtitle) : ""}</small>
            </div>
          </div>
          <div class="admin-row-actions">
            <button type="button" data-timer-edit="${esc(t.id)}">✏️ Edit</button>
            <button type="button" class="danger" data-timer-delete="${esc(t.id)}">🗑️ Delete</button>
          </div>
        </div>`;
      }).join("");

      listEl.querySelectorAll("[data-timer-edit]").forEach(btn => {
        btn.onclick = () => {
          const timer = timers.find(t => t.id === btn.dataset.timerEdit);
          if (!timer) {
            adminToast("Timer not found.", true);
            loadTimers();
            return;
          }
          editingTimerId = timer.id;
          $("timerTitle").value = timer.title || "";

          if (timer.targetDate) {
            try {
              const d = new Date(timer.targetDate);
              if (Number.isFinite(d.getTime())) {
                const pad = n => String(n).padStart(2, "0");
                $("timerDate").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
              } else {
                $("timerDate").value = "";
              }
            } catch (e) {
              $("timerDate").value = "";
            }
          } else {
            $("timerDate").value = "";
          }
          $("timerPoster").value = timer.poster || "";
          $("timerSubtitle").value = timer.subtitle || "";
          updateTimerFormMode(timer.title || timer.id);
          updateTimerDatePreview();

          adminToast("✓ Timer loaded for editing.");
          $("timerTitle").scrollIntoView({ behavior: "smooth", block: "center" });
        };
      });

      listEl.querySelectorAll("[data-timer-delete]").forEach(btn => {
        btn.onclick = async () => {
          const targetId = btn.dataset.timerDelete;
          const timer = timers.find(t => t.id === targetId);
          if (!confirm(`Delete timer "${timer ? timer.title : targetId}"?`)) return;
          btn.disabled = true;
          try {
            await requireAdmin();
            await deleteDoc(doc(db, "timers", targetId));
            if (editingTimerId === targetId) clearTimerForm();
            await loadTimers();
            document.dispatchEvent(new CustomEvent("timers-changed"));
            adminToast("🗑️ Timer deleted");
          } catch (e) {
            console.error(e);
            btn.disabled = false;
            adminToast(e.message, true);
          }
        };
      });
    } catch (e) {
      console.error(e);
      if (listEl) listEl.innerHTML = `<p style="color:var(--danger);padding:20px">${esc(e.message)}</p>`;
      adminToast(e.message, true);
    }
  }

  async function saveTimer() {
    const statusEl = $("timerStatus");
    const saveBtn = $("timerSave");
    if (saveBtn) saveBtn.disabled = true;
    try {
      await requireAdmin();
      const titleEl = $("timerTitle");
      const dateEl = $("timerDate");
      const title = titleEl ? titleEl.value.trim() : "";
      const date = dateEl ? dateEl.value : "";
      if (!title || !date) throw new Error("Title and date are required.");

      const parsedDate = new Date(date);
      if (!Number.isFinite(parsedDate.getTime())) throw new Error("Please select a valid date and time.");

      const wasEditing = !!editingTimerId;
      const id = editingTimerId || makeSlug(title, "timer");
      if (!wasEditing) {
        const existing = await getDoc(doc(db, "timers", id));
        if (existing.exists()) {
          const ok = confirm(`A timer named "${title}" already exists. Overwrite it?`);
          if (!ok) return;
        }
      }

      const posterEl = $("timerPoster");
      const subtitleEl = $("timerSubtitle");
      const poster = cleanUrl(posterEl ? posterEl.value : "");

      await setDoc(doc(db, "timers", id), {
        id,
        title,
        targetDate: parsedDate.toISOString(),
        poster,
        subtitle: subtitleEl ? subtitleEl.value.trim() : "",
        isConfig: false,
        updatedAt: serverTimestamp()
      }, { merge: true });

      clearTimerForm();
      if (statusEl) {
        statusEl.textContent = wasEditing ? "✓ Timer updated successfully!" : "✓ Timer saved successfully!";
        statusEl.style.color = "var(--success)";
      }
      adminToast(wasEditing ? "✓ Timer updated" : "✓ Timer saved");

      await loadTimers();
      document.dispatchEvent(new CustomEvent("timers-changed"));
    } catch (e) {
      console.error(e);
      if (statusEl) { statusEl.textContent = e.message; statusEl.style.color = "var(--danger)"; }
      adminToast(e.message, true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  /* ═══════════ FEEDBACK ═══════════ */
  async function loadFeedback() {
    const listEl = $("feedbackList");
    try {
      await requireAdmin();
      const snap = await getDocs(collection(db, "feedbacks"));
      const items = [];
      snap.forEach(d => items.push({ id: d.id, ...d.data() }));

      const ts = x => (x.createdAt && typeof x.createdAt.toMillis === "function") ? x.createdAt.toMillis() : 0;
      items.sort((a, b) => ts(b) - ts(a));

      if (!listEl) return;

      if (!items.length) {
        listEl.innerHTML = "<p style='padding:20px;text-align:center;opacity:0.6'>No feedback yet.</p>";
        return;
      }

      const shown = items.slice(0, 100);
      const notice = items.length > 100
        ? `<p style="padding:8px 12px;font-size:0.75rem;opacity:0.65">Showing latest 100 of ${items.length} feedback messages.</p>`
        : "";

      listEl.innerHTML = notice + shown.map(x => {
        const when = ts(x) ? new Date(ts(x)).toLocaleString() : "";
        return `<div class="admin-row">
          <div class="admin-row-content">
            <div class="admin-row-text">
              <b>${esc(x.user || "Guest")}</b>
              <small>${esc(when)}</small>
              <div style="margin-top:6px;white-space:pre-wrap;word-break:break-word;font-size:0.85rem">${esc(x.message || "")}</div>
            </div>
          </div>
          <div class="admin-row-actions">
            <button type="button" class="danger" data-feedback-delete="${esc(x.id)}">🗑️</button>
          </div>
        </div>`;
      }).join("");

      listEl.querySelectorAll("[data-feedback-delete]").forEach(btn => {
        btn.onclick = async () => {
          try {
            await requireAdmin();
            if (!confirm("Delete this feedback message?")) return;
            await deleteDoc(doc(db, "feedbacks", btn.dataset.feedbackDelete));
            adminToast("🗑️ Feedback deleted");
            loadFeedback();
          } catch (e) {
            console.error(e);
            adminToast(e.message, true);
          }
        };
      });
    } catch (e) {
      console.error(e);
      if (listEl) listEl.innerHTML = `<p style="color:var(--danger);padding:20px">${esc(e.message)}</p>`;
      adminToast(e.message, true);
    }
  }

  /* ═══════════ USERS ═══════════ */
  function renderUsers() {
    const searchEl = $("userSearch");
    const search = searchEl ? searchEl.value.toLowerCase().trim() : "";
    const filtered = usersCache.filter(u =>
      ((u.displayName || "") + " " + (u.email || "")).toLowerCase().includes(search)
    );

    const listEl = $("userList");
    if (!listEl) return;

    if (!filtered.length) {
      listEl.innerHTML = "<p style='padding:20px;text-align:center;opacity:0.6'>No users.</p>";
      return;
    }

    const currentUid = auth.currentUser ? auth.currentUser.uid : "";

    listEl.innerHTML = filtered.map(u => {
      const initial = esc((u.displayName || u.email || "U").charAt(0).toUpperCase());
      const photoUrl = safeImgUrl(u.photoURL);
      const avatar = photoUrl
        ? `<img src="${esc(photoUrl)}" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;border-radius:50%" alt="">`
        : initial;
      const isPrimaryAdmin = (u.email || "").toLowerCase() === ADMIN_EMAIL.toLowerCase();
      const isSelf = u.id === currentUid;
      const isAdm = u.role === "admin" || isPrimaryAdmin;
      const roleBadge = isAdm
        ? '<span class="badge badge-admin">ADMIN</span>'
        : '<span class="badge badge-user">USER</span>';
      const roleBtn = isPrimaryAdmin
        ? '<span class="badge badge-admin" title="Primary admin email">OWNER</span>'
        : isSelf
          ? '<span class="badge badge-user" title="Cannot demote yourself">YOU</span>'
          : isAdm
            ? '<button type="button" data-user-demote="' + esc(u.id) + '">⬇ Demote</button>'
            : '<button type="button" data-user-promote="' + esc(u.id) + '">⬆ Promote</button>';

      return `<div class="admin-row">
        <div class="admin-row-content">
          <div style="width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--primary),var(--secondary));color:#000;font-weight:800;overflow:hidden;flex-shrink:0">${avatar}</div>
          <div class="admin-row-text">
            <b>${esc(u.displayName || "User")}</b>
            <small>${esc(u.email || "")}</small>
          </div>
        </div>
        <div class="admin-row-actions">${roleBadge}${roleBtn}</div>
      </div>`;
    }).join("");

    listEl.querySelectorAll("[data-user-promote]").forEach(btn => {
      btn.onclick = () => setUserRole(btn.dataset.userPromote, "admin");
    });
    listEl.querySelectorAll("[data-user-demote]").forEach(btn => {
      btn.onclick = () => setUserRole(btn.dataset.userDemote, "user");
    });
  }

  async function loadUsers() {
    try {
      await requireAdmin();
      const snap = await getDocs(collection(db, "users"));
      const users = [];
      snap.forEach(d => users.push({ id: d.id, ...d.data() }));
      usersCache = users;
      renderUsers();
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  async function setUserRole(uid, role) {
    try {
      const me = await requireAdmin();
      if (uid === me.uid && role !== "admin") {
        throw new Error("You cannot demote your own account.");
      }
      await updateDoc(doc(db, "users", uid), { role, updatedAt: serverTimestamp() });
      adminToast("✓ Role updated to " + role);
      loadUsers();
    } catch (e) {
      console.error(e);
      adminToast(e.message, true);
    }
  }

  /* ═══════════ EVENT BINDINGS ═══════════ */
  document.addEventListener("admin-open", openAdminPanel);

  const adminClose = $("adminClose");
  if (adminClose) adminClose.addEventListener("click", closeAdminPanel);

  document.querySelectorAll(".admin-tab").forEach(tab => {
    tab.addEventListener("click", () => switchAdminTab(tab.dataset.adminTab));
  });

  const tmdbSearchBtn = $("tmdbSearch");
  if (tmdbSearchBtn) tmdbSearchBtn.addEventListener("click", tmdbSearch);

  const tmdbQueryInput = $("tmdbQuery");
  if (tmdbQueryInput) {
    tmdbQueryInput.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); tmdbSearch(); }
    });
  }

  const savePublish = $("movieSavePublish");
  if (savePublish) savePublish.addEventListener("click", () => saveMovie("published"));

  const saveDraft = $("movieSaveDraft");
  if (saveDraft) saveDraft.addEventListener("click", () => saveMovie("draft"));

  const formClear = $("movieFormClear");
  if (formClear) formClear.addEventListener("click", clearMovieForm);

  const catalogSearch = $("catalogSearch");
  if (catalogSearch) catalogSearch.addEventListener("input", renderCatalog);

  const catalogFilter = $("catalogFilter");
  if (catalogFilter) catalogFilter.addEventListener("change", renderCatalog);

  const timerSave = $("timerSave");
  if (timerSave) timerSave.addEventListener("click", saveTimer);

  const timerClear = $("timerClear");
  if (timerClear) timerClear.addEventListener("click", clearTimerForm);

  const timerDate = $("timerDate");
  if (timerDate) timerDate.addEventListener("input", updateTimerDatePreview);

  const toggleDefaultBtn = $("toggleDefaultTimerBtn");
  if (toggleDefaultBtn) toggleDefaultBtn.addEventListener("click", toggleDefaultCountdown);

  const timerTmdbSearchBtn = $("timerTmdbSearch");
  if (timerTmdbSearchBtn) timerTmdbSearchBtn.addEventListener("click", timerTmdbSearch);

  const timerTmdbQueryInput = $("timerTmdbQuery");
  if (timerTmdbQueryInput) {
    timerTmdbQueryInput.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); timerTmdbSearch(); }
    });
  }

  const saveDefaultThemeBtn = $("adminSaveDefaultTheme");
  if (saveDefaultThemeBtn) saveDefaultThemeBtn.addEventListener("click", saveDefaultTheme);

  const addCatBtn = $("addCategoryBtn");
  if (addCatBtn) addCatBtn.addEventListener("click", addCustomCategory);

  const newCatInput = $("newCategoryInput");
  if (newCatInput) {
    newCatInput.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); addCustomCategory(); }
    });
  }

  const userSearch = $("userSearch");
  if (userSearch) userSearch.addEventListener("input", renderUsers);

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      const panel = $("adminPanel");
      if (panel && panel.classList.contains("open")) closeAdminPanel();
    }
  });

  console.log("✅ Admin module loaded (Timers Editable & PWA Ready)");
}
